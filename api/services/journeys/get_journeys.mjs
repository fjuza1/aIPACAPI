import { db_journey } from '../../shared/config.mjs'
import { getAd, getDataId } from '../../shared/helpers.mjs'
/**
 * Fetches all journey documents.
 *
 * @async
 * @returns {Promise<Array<Object>>} All documents in the journeys collection.
 */
export const getJns = async () => {
 return await getAd(db_journey)
}
/**
 * Fetches a single journey document by id.
 *
 * @async
 * @param {string} id - The journey document's `_id`.
 * @returns {Promise<Object|null>} The matching journey document, or `null` if not found.
 */
export const getJn = async id => {
 return await getDataId(db_journey, id)
}
