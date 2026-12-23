import { TYPES_LIST } from '../shared/config.mjs'
import { getDataByKey } from '../shared/helpers.mjs'
import handleRes from '../shared/resHandler.mjs'

/**
 * Validates project input types against a predefined types list.
 * @async
 * @param {Object} reqObject - The request object containing project data.
 * @param {string[]} reqObject.types - Array of project type names to validate.
 * @returns {Promise<Object>} A promise that resolves to an object containing:
 *   - If valid: `{valid: true}`
 *   - If invalid: Error response object from `handleRes()` with error message and details.
 * @throws {Object} Returns error response if types array is missing, not an array, or contains invalid types.
 */
export const validateProjectInps = async reqObject => {
    const projectTypes = reqObject.types

    if (!projectTypes || !Array.isArray(projectTypes)) {
        return handleRes('type', {
            writeErrors: { message: 'Types array is required.' },
        })
    }

    const foundCategories = await getDataByKey(TYPES_LIST, 'name', undefined, {
        multiple: true,
        multipleValues: projectTypes,
    })

    // Validate category exists and matches
    const categoryMatches = projectTypes?.length === foundCategories?.length
    if (!categoryMatches) {
        return handleRes('type', {
            writeErrors: { message: 'Incorrectly assigned type.' },
        })
    }
    return { valid: true }
}
