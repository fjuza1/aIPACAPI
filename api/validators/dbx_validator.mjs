import { connect } from '../shared/server.mjs'
import { MAX_FILE_SIZE_BYTES } from '../shared/config.mjs'
import { getDataByKey } from '../shared/helpers.mjs'
/**
 * Checks whether a file type is present in a whitelist/blacklist-style reference collection.
 *
 * @async
 * @param {string} collection_name - Name of the reference collection to check (e.g. `file_whitelist`).
 * @param {string} key - The field name to look up by.
 * @param {*} value - The value to match against `key`.
 * @returns {Promise<boolean|undefined>} `true` if a matching entry with a non-empty `mimeType` exists, `false` if it's empty, or `undefined` if no entry is found.
 */
export const fileAllowedToUpload = async (collection_name, key, value) => {
 const type = await getDataByKey(collection_name, key, value)
 if (!type) return
 return Object.values(type?.mimeType).length > 0
}
/**
 * Validates a file intended for upload to Dropbox: folder/mime-type consistency,
 * max size, whitelisted mime type, and non-blacklisted destination folder.
 *
 * @async
 * @param {string} path - The destination Dropbox path (used to infer image-folder conventions).
 * @param {number} fileSize - The file size in bytes.
 * @param {string} mimeType - The file's MIME type.
 * @returns {Promise<{valid: true}|{writeErrors: Array<{message: string}>}>} `{valid: true}` if all checks pass, otherwise an object with a `writeErrors` array describing each failure.
 */
export const dbxFileValidator = async (path, fileSize, mimeType) => {
 const error = []
 const db = await connect()
 const picsFolderIndicators = ['img', 'image', 'pics']
 const normalisedPath = path.trim().toLowerCase()

 // folder and file type validation
 if (
  !mimeType.includes('image') &&
  picsFolderIndicators.some(indicator => !normalisedPath.includes(indicator))
 )
  error[error.length] = {
   message: `You tried to upload image into a non-image folder. Please use an appropriate folder.`,
  }

 // file size validation
 const isMaxSize = fileSize <= MAX_FILE_SIZE_BYTES
 if (!isMaxSize)
  error[error.length] = {
   message: `File size exceeds the maximum limit of ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`,
  }
 // file to be uploaded is allowed in whitelist
 const isAllowedType = await fileAllowedToUpload(
  'file_whitelist',
  'mimeType',
  mimeType
 )
 if (!isAllowedType)
  error[error.length] = {
   message: `File type ${mimeType} is not allowed. Please upload a valid file type.`,
  }

 // upload is allowed to folder
 const isAllowedFolder = await fileAllowedToUpload(
  'folder_id_blacklist',
  'absolute_path',
  normalisedPath.trim().toLowerCase()
 )
 if (isAllowedFolder)
  error[error.length] = {
   message: `Uploads to the folder path ${path} are not allowed. Please choose a different folder.`,
  }
 return error.length > 0 ? { writeErrors: error } : { valid: true }
}
