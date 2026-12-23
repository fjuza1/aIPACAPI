import { LEVL } from '../shared/config.mjs'
import { validateBodyInputs, getDataByKey } from '../shared/helpers.mjs'

/**
 * Validates skill input data from a request object.
 * Performs validation checks on level, levelNumber, and category against reference data.
 *
 * @async
 * @param {Object} reqObject - The request object containing skill data to validate
 * @param {string} reqObject.level - The skill level to validate
 * @param {number} reqObject.levelNumber - The numeric representation of the skill level
 * @param {string} reqObject.category - The skill category to validate
 *
 * @returns {Promise<Object>} An object containing validation result
 * @returns {Promise<boolean>} result.valid - True if all validations pass
 * @returns {Promise<Object>} result.writeErrors - Error object if validation fails, containing an error message
 *
 * @throws {Object} Returns error response if:
 *  - Level or levelNumber do not exist in reference data
 *  - levelNumber does not match the provided level
 *  - Category does not exist or does not match in reference data
 */
export const validateSkillInps = async reqObject => {
    const isValidLevel = await validateBodyInputs('levels', reqObject, 'level')
    const isValidLevelNum = await validateBodyInputs(
        'levels',
        reqObject,
        'levelNumber'
    )
    const foundLevel = await getDataByKey(LEVL, 'level', reqObject.level)
    const foundCategory = await getDataByKey(
        'list_categories',
        'name',
        reqObject.category
    )

    // Validate level + levelNumber existence in reference data
    if (!isValidLevel || !isValidLevelNum) {
        return {
            writeErrors: {
                message: 'You cannot assign non existent values to a record.',
            },
        }
    }

    // Validate matching levelNumber for the level
    const levelMatches = foundLevel.levelNumber === reqObject.levelNumber
    if (!levelMatches) {
        return {
            writeErrors: { message: 'Incorrectly assigned level and level number.' },
        }
    }

    // Validate category exists and matches
    const categoryMatches = foundCategory?.name === reqObject.category
    if (!categoryMatches) {
        return {
            writeErrors: { message: 'Incorrectly assigned category.' },
        }
    }
    return { valid: true }
}
