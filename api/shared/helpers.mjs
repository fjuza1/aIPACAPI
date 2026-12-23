import { connect } from './server.mjs'
import { ObjectId, Busboy, decode } from './lib.mjs'
import EmailValidator from 'emailvalid';
import { EMAIL_BLACKLIST, ALLOW_FREEMAIL } from './config.mjs';
import handleRes from './resHandler.mjs'
import { getLD } from '../services/lists.mjs'

/**
 * Clean a request body string by replacing carriage returns, newlines, and tab characters with spaces.
 *
 * This function performs a simple string replacement and does not parse or validate JSON.
 *
 * @param {string} json - The input string (for example, a raw JSON/request body) to sanitize.
 * @returns {string} A new string where all \r, \n, and \t characters are replaced with single spaces.
 */
export const cleanReqBody = json => json.replace(/[\r\n\t]/g, ' ')
/**
 * Clean and parse a raw request body.
 *
 * The function delegates cleaning to `cleanReqBody`, parses the cleaned string as JSON,
 * and returns the parsed object.
 *
 * @param {string|Buffer|unknown} body - Raw request payload to be cleaned and parsed as JSON.
 * @returns {Object} A new object composed of {..., ...parsedBody}.
 * @throws {SyntaxError} If the cleaned body is not valid JSON and JSON.parse fails.
 * @throws {ReferenceError} If `cleanReqBody` or `` are not defined in scope.
 */
export const parseBody = body => {
  const cleanBody = cleanReqBody(body)
  const parsedBody = JSON.parse(cleanBody)
  return parsedBody
}
/**
 * Parses a multipart form data request using Busboy.
 *
 * @async
 * @param {Object} req - The request object containing headers and rawBody
 * @param {Object} req.headers - The request headers needed for Busboy configuration
 * @param {Buffer} req.rawBody - The raw request body to be parsed
 * @returns {Promise<Object>} A promise that resolves to an object containing the parsed form data.
 *                            File fields will contain objects with filename, type (mimetype), and content properties.
 *                            Regular fields will contain their string values.
 */

// file handling
export const parseMultipartForm = req => {
  return new Promise((resolve, reject) => {
    const formData = {}
    const busboy = Busboy({
      headers: req.headers,
    })

    busboy.on('file', (fieldname, filestream, info) => {
      const { filename, encoding, mimeType } = info

      const chunks = []

      filestream.on('data', chunk => {
        chunks.push(chunk)
      })

      filestream.on('end', () => {
        const fileBuffer = Buffer.concat(chunks)
        formData[fieldname] = {
          metadata: {
            filename,
            type: mimeType,
            encoding,
          },
          content: fileBuffer,
        }
      })
    })
    busboy.on('field', (fieldname, value) => (formData[fieldname] = value))

    busboy.on('close', () => {
      resolve(formData)
    })

    busboy.on('error', err => {
      reject(err)
    })

    // Convert body to Buffer - Netlify provides body as string
    const bodyBuffer = req.isBase64Encoded
      ? Buffer.from(req.body, 'base64')
      : Buffer.from(req.body, 'utf8')

    busboy.write(bodyBuffer)
    busboy.end()
  })
}
/**
 * Retrieve the newest (most recently inserted) document from a collection.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @returns {Promise<Object|null>} The newest document or `null` if collection empty.
 */
export const getNewestRecord = async collection_name => {
  const db = await connect()
  return db.collection(collection_name).findOne(
    {},
    {
      sort: {
        _id: -1,
      },
      limit: 1,
    }
  )
}
/**
 * Bulk-delete non-original records from the given collection.
 *
 * Deletes documents where the `original` field is `false` and returns the
 * standardized response from `handleRes`.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @returns {Promise<Object>} The result of `handleRes(collection_name, deleteResult)`.
 */
export const BDN = async collection_name => {
  const db = await connect()
  const data = await db.collection(collection_name).deleteMany({
    original: false,
  })
  return handleRes(collection_name, data)
}
/**
 * Delete a single document by `_id`.
 *
 * Note: this function expects `id` to be either an ObjectId or already-converted id.
 * The caller is responsible for ensuring `id` is the correct type (other helpers
 * in this file sometimes convert via `new ObjectId(id)`).
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @param {import('mongodb').ObjectId|any} id - Document id to delete.
 * @returns {Promise<Object>} The standardized response returned by `handleRes`.
 */
export const delOne = async (collection_name, id) => {
  const db = await connect()
  const data = await db.collection(collection_name).deleteOne({
    _id: id,
  })
  return handleRes(collection_name, data)
}
/**
 * Fetch all documents from a collection.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @returns {Promise<Object>} The standardized response returned by `handleRes(collection_name, docsArray)`.
 */
export const getAd = async (collection_name, event) => {
  const db = await connect()
  const data = await db.collection(collection_name).find({}).toArray()
  return data
}
/**
 * Fetch a single document by `_id` and wrap it with `handleRes`.
 *
 * Converts a string `id` to `ObjectId` and returns `handleRes` output.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @param {string|import('mongodb').ObjectId} id - The document id to fetch.
 * @param {string} [reqs] - Optional request descriptor used in `handleRes` metadata.
 * @returns {Promise<Object>} The standardized response returned by `handleRes` for the document.
 */
export const getDataId = async (collection_name, id, reqs) => {
  const db = await connect()
  const data = await db.collection(collection_name).findOne({
    _id: new ObjectId(id),
  })
  return data
}
/**
 * Determine whether a record is marked as original and produce a protective response.
 *
 * Parses the stored `body` field (if present) and inspects `data.original`.
 * If the record is original, the function returns a response object indicating
 * that updates/deletes are not permitted; otherwise it returns the raw data.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @param {string|import('mongodb').ObjectId} id - The document id to check.
 * @returns {Promise<{response: any, isOriginalRecord: boolean}>} Object containing the
 * standard `response` and a boolean `isOriginalRecord` flag.
 */
export const getDataOriginality = async (collection_name, id) => {
  const data = await getDataId(collection_name, id)
  const parsedOriginal = data?.original
  const response =
    parsedOriginal === true
      ? {
        writeErrors: {
          message: 'You cannot update or remove the original data.',
        },
      }
      : data
  const isOriginal = {
    response: response,
    isOriginalRecord: parsedOriginal,
  }
  return isOriginal
}
/**
 * Insert a new record into the collection, merging with ``.
 *
 * After insertion the function fetches and returns the newly inserted record
 * via `getDataId` so the caller receives the standardized `handleRes` payload.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @param {Object} body - Document body to insert (will be shallow-merged with ``).
 * @returns {Promise<Object>} The standardized `handleRes` response for the created document.
 */
export const addRrcs = async (collection_name, body) => {
  const db = await connect()
  await db.collection(collection_name).insertOne(body)
  const lastRecord = await getNewestRecord(collection_name)
  return await getDataId(collection_name, lastRecord._id, 'post')
}
/**
 * Update an existing record by `_id`, protecting original records from modification.
 *
 * If the target document is marked as original, the function returns the protective
 * `handleRes` response and does not apply the update. Otherwise it updates the
 * document with `$set` and returns the updated document via `getDataId`.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @param {string|import('mongodb').ObjectId} id - The id of the document to update.
 * @param {Object} body - Fields to set on the document.
 * @returns {Promise<Object>} The standardized `handleRes` result for the updated document or protective response.
 */
export const updtRrcs = async (collection_name, id, body) => {
  id = new ObjectId(id)
  const db = await connect()
  const { response, isOriginalRecord } = await getDataOriginality(
    collection_name,
    id
  )
  if (isOriginalRecord) {
    return handleRes(collection_name, response)
  } else {
    await db.collection(collection_name).updateOne(
      {
        _id: new ObjectId(id),
      },
      {
        $set: body,
      }
    )
    return await getDataId(collection_name, id, 'put')
  }
}
/**
 * Delete a resource by `_id`, protecting original records from deletion.
 *
 * If the document is original the function returns the protective `handleRes`
 * response; otherwise it delegates deletion to `delOne`.
 *
 * @param {string} collection_name - Name of the MongoDB collection.
 * @param {string|import('mongodb').ObjectId} id - The id of the document to delete.
 * @returns {Promise<Object>} The standardized `handleRes` result for deletion or protective response.
 */
export const delRsrc = async (collection_name, id) => {
  id = new ObjectId(id)
  const db = await connect()
  const { response, isOriginalRecord } = await getDataOriginality(
    collection_name,
    id
  )
  if (isOriginalRecord) return handleRes(collection_name, response)
  else return await delOne(collection_name, id)
}
/**
 * Asynchronously checks whether the value of a given key in the request body
 * already exists in a remotely fetched list for a specified type.
 *
 * The function fetches list data via getLD(type) and inspects the `data`
 * array returned. It returns true if any item in that array has a property
 * equal (===) to the value of reqBody[key].
 *
 * @async
 * @param {string} type - Identifier used to fetch the relevant list data via getLD.
 * @param {Object} [reqBody={}] - Request body object containing the value to validate.
 * @param {string} key - Property name to compare between reqBody and each item in the fetched list.
 * @returns {Promise<boolean>} Resolves to true if an item with the same value for `key` exists; otherwise false.
 * @throws {Error} Propagates any error thrown by getLD or if the fetched data is not in the expected shape.
 *
 * @example
 * // returns true if an existing item has the same 'name' as req.body.name
 * await validateBodyInputs('skills', req.body, 'name');
 */
export const validateBodyInputs = async (type, reqBody = {}, key) => {
  const listData = await getLD(type)
  return listData.some(item => item[key] === reqBody[key])
}
/**
 * Retrieves data from a MongoDB collection by a specified key-value pair.
 *
 * @async
 * @param {string} collection_name - The name of the MongoDB collection to query
 * @param {string} key - The field name to search by
 * @param {*} value - The value to match against the specified key
 * @param {Object} [options={}] - Optional configuration object
 * @param {boolean} [options.multiple] - If true, returns multiple documents matching multipleValues
 * @param {Array} [options.multipleValues] - Array of values to search for when multiple is true
 * @returns {Promise<Object|Array|null>} - A promise that resolves to a single document, array of documents, or null if not found
 */
export const getDataByKey = async (
  collection_name,
  key,
  value,
  options = {}
) => {
  let data
  const db = await connect()
  const { multiple, multipleValues } = options

  if (multiple && Array.isArray(multipleValues)) {
    const distinctValues = [...new Set(multipleValues)]
    data = await db
      .collection(collection_name)
      .find({
        [key]: {
          $in: distinctValues,
        },
      })
      .toArray()
  } else
    data = await db.collection(collection_name).findOne({
      [key]: value,
    })
  return data
}
/**
 * Finds the highest numerical value associated with a specific key in an array
 * of objects, increments that value by one, and returns a new object
 * containing the generated sequential ID.
 *
 * This function is useful for automatically generating the next unique ID
 * (e.g., primary keys in a client-side database or sequence numbers).
 *
 * @param {Array<Object>} data - The array of objects to be searched for the highest key value.
 * @param {string} key - The property name (e.g., 'id', 'order') whose numerical value will be evaluated and incremented.
 * @returns {Object} A new object with a computed property name [key] set to the next sequential number.
 *
 * @example
 * const records = [{id: 101}, {id: 105}, {id: 99}, {id: null}];
 * const nextId = increaseLatestNum(records, 'id');
 * // nextId is { id: 106 }
 */
export const increaseLatestNum = (data, key) => {
  const highestKey = data.reduce((max, cur) => {
    const currentNum = cur[key] || 0
    if (isNaN(currentNum)) return max
    return Math.max(max, currentNum)
  }, 0)
  return {
    [key]: +highestKey + 1,
  }
}
/**
 * Decodes a JWT session token.
 *
 * @param {string} token - The JWT to decode.
 * @returns {{header: Object, payload: Object, signature: string}|undefined} The decoded token, or `undefined` if no token was given.
 */
export const getSession = token => {
  if (!token) return
  const decoded = decode(token)
  return decoded
}
/**
 * Checks whether a JWT session token's `exp` claim is in the past.
 *
 * @param {string} token - The JWT to check.
 * @returns {boolean} `true` if the token is expired (or undecodable), otherwise `false`.
 */
export const sessionHasExpired = token =>
  Math.round(new Date().getTime() / 1000, 1) > getSession(token)?.payload?.exp
/**
 * Validates a password against the defined PASSWORD_REGEX.
 *
 * @param {string} password - The password to validate.
 * @returns {boolean} `true` if the password meets the criteria, otherwise `false`.
 */
export const PasswordValidator = (password) =>
  /((?=.*\d)|(?=.*\W+))(?![.\n])(?=.*[A-Z])(?=.*[a-z]).*$/.test(password);
/**
* Capitalizes the first letter of a given word.
*
* @function capitalise
* @param {string} word - The word to capitalize.
* @returns {string} - The capitalized word.
*
* @example
* capitalise('hello') // returns 'Hello'
* capitalise('world') // returns 'World'
*/
export const capitalise = word =>
  word.charAt(0).toUpperCase() + word.slice(1, word.length)

export const isEmailValid = (email) => {
  const emailValidator = new EmailValidator({ allowFreemail: true });
  EMAIL_BLACKLIST.forEach(domain => emailValidator.blacklist(domain));
  // Kontrola validity emailu
  return emailValidator.check(email).valid;
};
