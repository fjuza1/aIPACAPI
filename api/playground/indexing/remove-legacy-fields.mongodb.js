import { MongoClient } from 'mongodb'

// Node migration: strip legacy archive/status fields left over from earlier
// schema iterations. Run after apply-architecture-schema.mongodb.js.

const database = process.env.DB_NAME ?? 'autoPortfolioTest'
const connectionString = process.env.DB_URI

if (!connectionString) throw new Error('Missing DB_URI')

const client = new MongoClient(connectionString)
await client.connect()
const databaseDb = client.db(database)

const collections = ['skills', 'projects', 'journey', 'certifications']
const fieldsToRemove = ['status', 'archivedAt', 'archivedByUserId']

try {
    // Include every list_* lookup collection alongside the explicit domain collections
    const listCollections = await databaseDb
        .listCollections({ name: { $regex: '^list_' } }, { nameOnly: true })
        .toArray()
    const targetCollections = [...collections, ...listCollections.map(c => c.name)]

    for (const collection of targetCollections) {
        const collectionExists = await databaseDb
            .listCollections({ name: collection }, { nameOnly: true })
            .hasNext()
        if (!collectionExists) {
            console.log(`${collection} collection does not exist, skipping.`)
            continue
        }

        // Drop the validator temporarily so the $unset below isn't rejected
        // by an existing schema that still lists these fields.
        await databaseDb.command({
            collMod: collection,
            validator: {},
            validationLevel: 'off',
        })

        const result = await databaseDb
            .collection(collection)
            .updateMany({}, { $unset: Object.fromEntries(fieldsToRemove.map(f => [f, ''])) })

        console.log(`${collection}: matched ${result.matchedCount}, modified ${result.modifiedCount}`)
    }

    console.log(`Legacy field cleanup completed for ${targetCollections.join(', ')}.`)
} finally {
    await client.close()
}
