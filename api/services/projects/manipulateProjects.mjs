import { db_projects } from '../../shared/config.mjs'
import { addRrcs, updtRrcs, increaseLatestNum, getAd } from '../../shared/helpers.mjs'
import { validateProjectInps } from '../../validators/projects_validations.mjs'
import handleRes from '../../shared/resHandler.mjs'

/**
 * Validates and creates a new project record.
 *
 * @async
 * @param {Object} reqObject - The project fields to insert, including `types`.
 * @returns {Promise<Object|string>} The standardized `handleRes` response for the created document, or `''` if validation fails.
 */
export const addProject = async reqObject => {
    const data = await validateProjectInps(reqObject)
    return data.valid ? addRrcs(db_projects, reqObject) : ''
}

/**
 * Validates and updates an existing project record by id.
 *
 * @async
 * @param {string} id - The project document's `_id`.
 * @param {Object} reqObject - Fields to update on the project, including `types`.
 * @returns {Promise<Object|string>} The standardized `handleRes` response for the updated document, or `''` if validation fails.
 */
export const updateProject = async (id, reqObject) => {
    const data = await validateProjectInps(reqObject)
    return data.valid ? updtRrcs(db_projects, id, reqObject) : ''
}
