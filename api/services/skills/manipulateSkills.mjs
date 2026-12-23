import { db_skills } from '../../shared/config.mjs'
import { addRrcs, updtRrcs } from '../../shared/helpers.mjs'
import { validateSkillInps } from '../../validators/skills_validator.mjs'
import handleRes from '../../shared/resHandler.mjs'
/**
 * Validates and creates a new skill record.
 *
 * @async
 * @param {Object} reqObject - The skill fields to insert (level, levelNumber, category, etc.).
 * @returns {Promise<Object|undefined>} The standardized `handleRes` response for the created document, or `undefined` if validation fails.
 */
export const addSkill = async reqObject => {
  const data = await validateSkillInps(reqObject)
  if (data.valid) return addRrcs(db_skills, reqObject)
}
/**
 * Validates and updates an existing skill record by id.
 *
 * @async
 * @param {string} id - The skill document's `_id`.
 * @param {Object} reqObject - Fields to update on the skill (level, levelNumber, category, etc.).
 * @returns {Promise<Object>} The standardized `handleRes` response for the updated document, or the validation error response if invalid.
 */
export const updateSkill = async (id, reqObject) => {
  const data = await validateSkillInps(reqObject)
  return data.valid
    ? updtRrcs(db_skills, id, reqObject)
    : handleRes(undefined, JSON.parse(data.body))
}
/**
 * Deletes a skill record by id.
 *
 * @async
 * @param {string} id - The skill document's `_id`.
 * @returns {Promise<void>} Not yet implemented.
 */
export const deleteSkill = async id => { }
