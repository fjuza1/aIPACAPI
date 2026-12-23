import { MongoClient } from 'mongodb'

// Node migration: apply the standard record fields and schemas to all non-list collections
// (skills, projects, journey, certifications) from docs/microservices-architecture.md.

const database = process.env.DB_NAME ?? 'autoPortfolioTest'
const applyChanges = true
const connectionString = process.env.DB_URI

if (!connectionString) throw new Error('Missing DB_URI')

const client = new MongoClient(connectionString)
await client.connect()
const databaseDb = client.db(database)

const now = new Date()
const sharedRequiredFields = [
    'createdAt',
    'updatedAt',
    'createdByUserId',
    'updatedByUserId',
]

const sharedProperties = {
    createdAt: { bsonType: 'date' },
    updatedAt: { bsonType: 'date' },
    createdByUserId: { bsonType: 'string' },
    updatedByUserId: { bsonType: 'string' },
    original: { bsonType: ['bool', 'null'] },
}

const schemas = {
    skills: {
        required: [
            ...sharedRequiredFields,
            'name',
            'normalizedName',
        ],
        properties: {
            ...sharedProperties,
            name: { bsonType: 'string', minLength: 1 },
            normalizedName: { bsonType: 'string', minLength: 1 },
            level: { bsonType: ['string', 'null'] },
            levelNumber: { bsonType: ['int', 'null'], minimum: 0 },
            category: { bsonType: ['string', 'null'] },
            imgPath: { bsonType: ['string', 'null'] },
            description: { bsonType: ['string', 'null'] },
        },
    },
    projects: {
        required: [
            ...sharedRequiredFields,
            'name',
            'normalizedName',
        ],
        properties: {
            ...sharedProperties,
            name: { bsonType: 'string', minLength: 1 },
            normalizedName: { bsonType: 'string', minLength: 1 },
            levelNumber: { bsonType: ['int', 'null'], minimum: 0 },
            description: { bsonType: ['string', 'null'] },
            types: {
                bsonType: ['array', 'null'],
                minItems: 1,
                items: { bsonType: 'string' },
            },
            url: { bsonType: ['string', 'null'] },
            imgPath: { bsonType: ['string', 'null'] },
        },
    },
    journey: {
        required: [
            ...sharedRequiredFields,
            'year',
            'content',
        ],
        properties: {
            ...sharedProperties,
            year: { bsonType: ['int', 'string'] },
            content: { bsonType: 'string', minLength: 1 },
        },
    },
    certifications: {
        required: [
            ...sharedRequiredFields,
            'platform',
            'title',
            'normalizedTitle',
            'instructor',
            'date_obtained',
            'date_started',
            'cert_url',
            'length',
        ],
        properties: {
            ...sharedProperties,
            platform: { bsonType: 'string', minLength: 1 },
            title: { bsonType: 'string', minLength: 1 },
            normalizedTitle: { bsonType: 'string', minLength: 1 },
            instructor: { bsonType: 'string', minLength: 1 },
            date_obtained: { bsonType: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
            date_started: { bsonType: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
            cert_url: { bsonType: 'string', minLength: 1 },
            length: { bsonType: 'string', minLength: 1 },
        },
    },
}

const getMissingRequiredFields = async (collection, fields) =>
    databaseDb
        .collection(collection)
        .find(
            { $or: fields.map(field => ({ [field]: { $exists: false } })) },
            { _id: 1 }
        )
        .limit(20)
        .toArray()

const getInvalidNames = async (collection, fieldName = 'name') =>
    databaseDb
        .collection(collection)
        .find(
            {
                $or: [
                    { [fieldName]: { $not: { $type: 'string' } } },
                    { [fieldName]: { $type: 'string', $regex: '^\\s*$' } },
                ],
            },
            { _id: 1, [fieldName]: 1 }
        )
        .limit(20)
        .toArray()

const getDuplicateNormalizedNames = async (collection, sourceField = 'name', normalizedField = 'normalizedName') =>
    databaseDb
        .collection(collection)
        .aggregate([
            { $match: { [sourceField]: { $type: 'string', $regex: '\\S' } } },
            {
                $project: {
                    [normalizedField]: { $toLower: { $trim: { input: `$${sourceField}` } } },
                },
            },
            {
                $group: {
                    _id: `$${normalizedField}`,
                    count: { $sum: 1 },
                    ids: { $push: '$_id' },
                },
            },
            { $match: { count: { $gt: 1 } } },
            { $limit: 20 },
        ])
        .toArray()

const getDuplicateProjectLevels = async () =>
    databaseDb
        .collection('projects')
        .aggregate([
            { $match: { levelNumber: { $exists: true } } },
            {
                $group: {
                    _id: '$levelNumber',
                    count: { $sum: 1 },
                    ids: { $push: '$_id' },
                },
            },
            { $match: { count: { $gt: 1 } } },
            { $limit: 20 },
        ])
        .toArray()

try {
    const preflightFailures = []

    for (const [collection, schema] of Object.entries(schemas)) {
        const collectionExists = await databaseDb
            .listCollections({ name: collection }, { nameOnly: true })
            .hasNext()
        if (!collectionExists) {
            preflightFailures.push(`${collection} collection does not exist`)
            continue
        }

        // Filter out shared required fields and normalized fields from validation
        // The shared fields will be backfilled by the migration
        const collectionSpecificRequired = schema.required.filter(
            field => !sharedRequiredFields.includes(field) &&
                field !== 'normalizedName' &&
                field !== 'normalizedTitle'
        )

        if (collectionSpecificRequired.length > 0) {
            const missingFields = await getMissingRequiredFields(collection, collectionSpecificRequired)
            if (missingFields.length) {
                preflightFailures.push(`${collection} has documents missing required fields: ${collectionSpecificRequired.join(', ')}`)
                console.dir(missingFields, { depth: null })
            }
        }

        // Check for invalid names/titles based on collection
        if (collection === 'skills' || collection === 'projects') {
            const invalidNames = await getInvalidNames(collection, 'name')
            if (invalidNames.length) {
                preflightFailures.push(`${collection} has empty or non-string names`)
                console.dir(invalidNames, { depth: null })
            }

            const duplicateNames = await getDuplicateNormalizedNames(collection, 'name', 'normalizedName')
            if (duplicateNames.length) {
                preflightFailures.push(`${collection} has duplicate normalized names`)
                console.dir(duplicateNames, { depth: null })
            }
        }

        if (collection === 'certifications') {
            const invalidTitles = await getInvalidNames(collection, 'title')
            if (invalidTitles.length) {
                preflightFailures.push(`${collection} has empty or non-string titles`)
                console.dir(invalidTitles, { depth: null })
            }

            const duplicateTitles = await getDuplicateNormalizedNames(collection, 'title', 'normalizedTitle')
            if (duplicateTitles.length) {
                preflightFailures.push(`${collection} has duplicate normalized titles`)
                console.dir(duplicateTitles, { depth: null })
            }
        }
    }

    const duplicateLevels = await getDuplicateProjectLevels()
    if (duplicateLevels.length) {
        preflightFailures.push('projects has duplicate levelNumber values')
        console.dir(duplicateLevels, { depth: null })
    }

    if (preflightFailures.length) {
        throw new Error(`Migration stopped: ${preflightFailures.join('; ')}`)
    }

    if (!applyChanges) {
        console.log(
            'Preflight passed. Set applyChanges to true and rerun to apply the migration.'
        )
    } else {
        for (const [collection, schema] of Object.entries(schemas)) {
            // Drop any validator left over from a previous run so the backfill below isn't rejected
            await databaseDb.command({
                collMod: collection,
                validator: {},
                validationLevel: 'off',
            })

            // Build the update set based on collection type
            const updateSet = {
                createdAt: { $ifNull: ['$createdAt', now] },
                updatedAt: now,
                createdByUserId: { $ifNull: ['$createdByUserId', 'migration'] },
                updatedByUserId: 'migration',
            }

            // Add normalized fields based on collection
            if (collection === 'skills' || collection === 'projects') {
                updateSet.normalizedName = { $toLower: { $trim: { input: '$name' } } }
            } else if (collection === 'certifications') {
                updateSet.normalizedTitle = { $toLower: { $trim: { input: '$title' } } }
            }

            await databaseDb.collection(collection).updateMany({}, [
                {
                    $set: updateSet,
                },
                {
                    // status is no longer part of the schema; strip leftovers from earlier runs
                    $unset: ['status'],
                },
            ])

            await databaseDb.command({
                collMod: collection,
                validator: {
                    $jsonSchema: {
                        bsonType: 'object',
                        required: schema.required,
                        properties: schema.properties,
                    },
                },
                validationLevel: 'strict',
                validationAction: 'error',
            })

            // Create unique indexes based on collection
            if (collection === 'skills' || collection === 'projects') {
                await databaseDb
                    .collection(collection)
                    .createIndex({ normalizedName: 1 }, { unique: true })
            } else if (collection === 'certifications') {
                await databaseDb
                    .collection(collection)
                    .createIndex({ normalizedTitle: 1 }, { unique: true })
            }
        }

        // Create additional index for projects
        await databaseDb
            .collection('projects')
            .createIndex({ levelNumber: 1 }, { unique: true })
        console.log('Migration completed for skills, projects, journey, and certifications.')
    }
} finally {
    await client.close()
}
