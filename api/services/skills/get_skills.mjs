import { db_skills } from '../../shared/config.mjs'
import { getAd, getDataId } from '../../shared/helpers.mjs'
/**
 * Fetches all skill documents.
 *
 * @async
 * @returns {Promise<Array<Object>>} All documents in the skills collection.
 */
export const getSks = async () => {
 return await getAd(db_skills)
}
/**
 * Fetches a single skill document by id.
 *
 * @async
 * @param {string} id - The skill document's `_id`.
 * @returns {Promise<Object|null>} The matching skill document, or `null` if not found.
 */
export const getSk = async id => {
 return await getDataId(db_skills, id)
}
