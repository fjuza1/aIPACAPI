import handleRes from '../../shared/resHandler.mjs'
import { updtRrcs, getDataId } from '../../shared/helpers.mjs'
import { uploadFileToDbx, createSharedLink } from './filles.mjs'
/**
 * Uploads a skill's file to Dropbox and updates the skill record with a public preview URL.
 *
 * @async
 * @param {Object} event - The Netlify Function event.
 * @param {Object} event.queryStringParameters - Query params, expects `path` and `id` (the skill's `_id`).
 * @returns {Promise<Object>} The updated skill document (via `updtRrcs`) with `imgPath` set to the file's preview URL.
 * @throws {Error} If uploading to Dropbox or creating the shared link fails.
 */
export const sendDbxFile = async event => {
    const { queryStringParameters } = event
    const { path, id, type } = queryStringParameters || {}
    const file = await uploadFileToDbx(event, path, undefined)
    const sharedLink = await createSharedLink(file.path, {
        access: 'viewer',
        allow_download: false,
        audience: 'public',
    })
    const previewUrl = sharedLink.replace('dl=0', 'raw=1')
    const skill = await updtRrcs('skills', id, { imgPath: previewUrl })
    return skill
}
