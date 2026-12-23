import { db_projects } from '../../shared/config.mjs'
import { getAd, getDataId } from '../../shared/helpers.mjs'
/**
 * Fetches all project documents.
 *
 * @async
 * @returns {Promise<Array<Object>>} All documents in the projects collection.
 */
export const getPJs = async () => {
 return await getAd(db_projects)
}
/**
 * Fetches a single project document by id.
 *
 * @async
 * @param {string} id - The project document's `_id`.
 * @returns {Promise<Object|null>} The matching project document, or `null` if not found.
 */
export const getPJ = async id => {
 return await getDataId(db_projects, id)
}
