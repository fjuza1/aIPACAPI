import { connectDbxClient } from '../../shared/server.mjs'
import { parseMultipartForm } from '../../shared/helpers.mjs'
import { dbxFileValidator } from '../../validators/dbx_validator.mjs'
import handleRes from '../../shared/resHandler.mjs'
/**
 * Gets (or creates) a public shared link for a file already stored in Dropbox.
 *
 * Checks for an existing shared link first to avoid duplicate link creation.
 *
 * @async
 * @param {string} path - The Dropbox file path to share.
 * @param {Object} options - Shared link settings passed to `sharingCreateSharedLinkWithSettings` (e.g. `access`, `allow_download`, `audience`).
 * @returns {Promise<string>} The shared link URL.
 * @throws {Error} If the Dropbox API request fails.
 */
export const createSharedLink = async (path, options) => {
  const dbx = connectDbxClient()
  try {
    const existingLink = await dbx.sharingListSharedLinks({
      path: path,
      direct_only: true,
    })

    if (existingLink.result.links.length > 0) {
      const url = existingLink.result.links[0].url
      await dbx.sharingModifySharedLinkSettings({ url, settings: options })
      return url
    }

    return (
      await dbx.sharingCreateSharedLinkWithSettings({
        path: path,
        settings: options,
      })
    ).result?.url
  } catch (err) {
    throw err
  }
}
/**
 * Parses a multipart file upload and uploads it to Dropbox after validation.
 *
 * @async
 * @param {Object} file - The Netlify Function event (or request-like object) containing the multipart body.
 * @param {string} path - The target Dropbox folder path (leading slash optional).
 * @param {string} tableName - Reserved/unused; the collection the file is associated with.
 * @param {string} [id] - Reserved/unused; the id of the record the file is associated with.
 * @returns {Promise<Object>} On success, an object with `url`, `id`, `name`, `mimeType`, `size`, and `path` of the uploaded file. On validation failure, the standardized `handleRes` error response.
 * @throws {Error} If the Dropbox upload request fails.
 */
export const uploadFileToDbx = async (file, path, tableName, id) => {
  // 2. Parse file data (Custom logic based on your multipart implementation)
  const fileMultipart = await parseMultipartForm(file)
  const parsedFile = fileMultipart?.file
  const fileName = parsedFile?.metadata?.filename
  const mimeType = parsedFile?.metadata?.type
  const fileBuffer = parsedFile?.content

  const uploadPath = !path?.startsWith('/')
    ? `/${path}/${fileName}`
    : `${path}/${fileName}`
  const dbx = connectDbxClient()
  try {
    const validationResult = await dbxFileValidator(
      uploadPath,
      fileBuffer.length,
      mimeType
    )
    if (validationResult?.valid !== true)
      return handleRes('dropboxFileUpload', validationResult, { req: 'Post' })

    // Upload file to Dropbox
    const uploadedFile = await dbx.filesUpload({
      path: uploadPath,
      contents: fileBuffer,
      mode: 'add',
      autorename: true,
    })
    return {
      url: uploadedFile.result.preview_url,
      id: uploadedFile.result.id,
      name: uploadedFile.result.name,
      mimeType: mimeType,
      size: `${(uploadedFile.result.size / 1048576).toFixed(2)} MB`,
      path: uploadedFile.result.path_display,
    }
  } catch (err) {
    throw err
  }
}
/**
 * Deletes a file from Dropbox by path.
 *
 * @async
 * @param {Object} event - The Netlify Function event.
 * @param {Object} event.queryStringParameters - Query params, expects `path` (and `action`, currently unused).
 * @param {import('dropbox').Dropbox} [dbx] - Optional Dropbox client instance (defaults to a new client).
 * @returns {Promise<{deletedCount: 0|1}>} `deletedCount: 1` if the file was deleted, `0` otherwise.
 * @throws {Error} If the Dropbox delete request fails.
 */
export const deleteFileFromDbx = async (event, dbx = connectDbxClient()) => {
  let data
  const { queryStringParameters } = event
  const { path, action } = queryStringParameters || {}
  try {
    const deletedFile = await dbx.filesDeleteV2({ path: path })
    const status = deletedFile?.status
    if (status === 200) data = { deletedCount: 1 }
    else data = { deletedCount: 0 }
  } catch (err) {
    throw err
  }
  return data
}
// deletedCount
