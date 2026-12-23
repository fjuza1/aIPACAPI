import { connectDbxClient } from '../../shared/server.mjs'
/**
 * Lists the entries of a Dropbox folder.
 *
 * @async
 * @param {import('dropbox').Dropbox} [dbx] - Optional Dropbox client instance (defaults to a new client).
 * @param {string} path - The Dropbox folder path to list.
 * @returns {Promise<Array<Object>>} The folder's entries (files/subfolders).
 * @throws {Error} If the Dropbox API request fails.
 */
export const getFoldersDbx = async (dbx = connectDbxClient(), path) => {
 try {
  const folders = await dbx.filesListFolder({ path })
  return folders.result.entries
 } catch (err) {
  throw new Error(`Error fetching folders from DropBox API: ${err.message}`)
 }
}
