import { journey_list } from '../../shared/config.mjs'
import { addRrcs, updtRrcs } from '../../shared/helpers.mjs'
/**
 * Creates a new journey record, tagging it as non-original.
 *
 * @async
 * @param {Object} reqObject - The journey fields to insert.
 * @returns {Promise<Object>} The standardized `handleRes` response for the created document.
 */
export const addJourney = async reqObject => {
    return addRrcs(journey_list, reqObject)
}
/**
 * Updates an existing journey record by id, protecting original records from modification.
 *
 * @async
 * @param {string} id - The journey document's `_id`.
 * @param {Object} reqObject - Fields to update on the journey.
 * @returns {Promise<Object>} The standardized `handleRes` response for the updated document.
 */
export const updateJourney = async (id, reqObject) => {
    return updtRrcs(journey_list, id, reqObject)
}
