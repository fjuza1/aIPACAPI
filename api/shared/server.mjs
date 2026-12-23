import { MongoClient, dropbox } from './lib.mjs';
import { API_TIMEOUT_SEC } from './config.mjs';
/**
 * Asynchronously creates and returns a MongoDB client and database string from environment variables.
 *
 * @async
 * @function declareConnectionProps
 * @returns {Promise<{db_string: string, client: MongoClient}>} An object containing the database string and a MongoDB client instance.
 */
const declareConnectionProps = async function () {
  const connection_string = process.env.DB_URI ?? (() => { throw new Error('Missing DB_URI') })()
  const db_string = process.env['DB_NAME']
    ?? (() => { throw new Error('Missing DB_NAME') })();

  const client = new MongoClient(connection_string)
  return { db_string, client }
};
let cachedClient = null
let cachedDb = null

/**
 * Establishes a connection to the database and returns the database instance.
 * Utilizes caching to avoid redundant connections.
 *
 * @async
 * @function
 * @returns {Promise<Db>} The connected database instance.
 * @throws Will throw an error if the connection fails.
 */
export const connect = async function () {
  // start chaching logic
  if (cachedDb && cachedClient) return cachedDb
  const { db_string, client } = await declareConnectionProps()
  const connectedClient = await client.connect({
    connectTimeoutMS: API_TIMEOUT_SEC * 1000,
  })
  cachedClient = connectedClient
  cachedDb = connectedClient.db(db_string)
  return cachedDb
};
export const connectDbxClient = (accessToken = process.env.ACCESS_TOKEN_DBX) =>
  new dropbox.Dropbox({ accessToken })
