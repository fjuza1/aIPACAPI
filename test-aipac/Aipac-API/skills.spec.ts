import { expect } from 'chai'
import esmock from 'esmock'

// Skills microservice: api/services/skills/** + api/validators/skills_validator.mjs
// DB access (api/helpers.mjs getDataByKey/validateBodyInputs/addRrcs) is mocked via esmock
// at the direct-dependency boundary so these run without a live MongoDB connection.
describe('skills service', () => {
  it('@smoke retrieves all skills from the skills collection', async () => {
    const skills = [{ _id: 's1', name: 'TypeScript' }]
    const { getSks } = await esmock('../../api/services/skills/get_skills.mjs', {
      '../../api/shared/helpers.mjs': {
        getAd: async (collection: string) => (collection === 'skills' ? skills : []),
      },
    })

    expect(await getSks()).to.deep.equal(skills)
  })

  it('@functional retrieves a skill by id', async () => {
    const skill = { _id: 's1', name: 'TypeScript' }
    const { getSk } = await esmock('../../api/services/skills/get_skills.mjs', {
      '../../api/shared/helpers.mjs': {
        getDataId: async (collection: string, id: string) =>
          collection === 'skills' && id === 's1' ? skill : null,
      },
    })

    expect(await getSk('s1')).to.deep.equal(skill)
  })

  it('@happy validates a matching level, level number and category', async () => {
    const { validateSkillInps } = await esmock('../../api/validators/skills_validator.mjs', {
      '../../api/shared/helpers.mjs': {
        validateBodyInputs: async () => true,
        getDataByKey: async (_collection: string, key: string) =>
          key === 'level' ? { levelNumber: 3 } : { name: 'Backend' },
      },
    })

    const result = await validateSkillInps({ level: 'Advanced', levelNumber: 3, category: 'Backend' })
    expect(result).to.deep.equal({ valid: true })
  })

  it('@security rejects a level / level-number mismatch', async () => {
    const { validateSkillInps } = await esmock('../../api/validators/skills_validator.mjs', {
      '../../api/shared/helpers.mjs': {
        validateBodyInputs: async () => true,
        getDataByKey: async (_collection: string, key: string) =>
          key === 'level' ? { levelNumber: 1 } : { name: 'Backend' },
      },
    })

    const result = await validateSkillInps({ level: 'Advanced', levelNumber: 3, category: 'Backend' })
    expect(result).to.deep.equal({
      writeErrors: { message: 'Incorrectly assigned level and level number.' },
    })
  })

  it('@security rejects a category that does not exist in reference data', async () => {
    const { validateSkillInps } = await esmock('../../api/validators/skills_validator.mjs', {
      '../../api/shared/helpers.mjs': {
        validateBodyInputs: async () => true,
        getDataByKey: async (_collection: string, key: string) =>
          key === 'level' ? { levelNumber: 3 } : { name: 'Frontend' },
      },
    })

    const result = await validateSkillInps({ level: 'Advanced', levelNumber: 3, category: 'Backend' })
    expect(result).to.deep.equal({
      writeErrors: { message: 'Incorrectly assigned category.' },
    })
  })

  it('@functional creates a skill record only once validation passes', async () => {
    const created = { _id: 'abc123', level: 'Advanced' }
    const { addSkill } = await esmock('../../api/services/skills/manipulateSkills.mjs', {
      '../../api/validators/skills_validator.mjs': {
        validateSkillInps: async () => ({ valid: true }),
      },
      '../../api/shared/helpers.mjs': {
        addRrcs: async () => created,
      },
    })

    expect(await addSkill({ level: 'Advanced', levelNumber: 3, category: 'Backend' })).to.deep.equal(created)
  })

  it('@regression updates a skill only once validation passes', async () => {
    const updated = { _id: 'abc123', level: 'Expert' }
    const { updateSkill } = await esmock('../../api/services/skills/manipulateSkills.mjs', {
      '../../api/validators/skills_validator.mjs': {
        validateSkillInps: async () => ({ valid: true }),
      },
      '../../api/shared/helpers.mjs': {
        updtRrcs: async (_collection: string, id: string) =>
          id === 'abc123' ? updated : null,
      },
    })

    expect(await updateSkill('abc123', { level: 'Expert', levelNumber: 4, category: 'Backend' })).to.deep.equal(
      updated
    )
  })

  it('@regression skips the database insert when skill validation fails', async () => {
    const { addSkill } = await esmock('../../api/services/skills/manipulateSkills.mjs', {
      '../../api/validators/skills_validator.mjs': {
        validateSkillInps: async () => ({ writeErrors: { message: 'nope' } }),
      },
      '../../api/shared/helpers.mjs': {
        addRrcs: async () => {
          throw new Error('addRrcs should not be called when validation fails')
        },
      },
    })

    expect(await addSkill({ level: 'x', levelNumber: 1, category: 'y' })).to.equal(undefined)
  })
})
