import { expect } from 'chai'
import esmock from 'esmock'
import { validateProjectInps } from '../../api/validators/projects_validations.mjs'

// Projects microservice: api/services/projects/** + api/validators/projects_validations.mjs
describe('projects service', () => {
  it('@security rejects a non-array types field without touching the database', async () => {
    // Real (unmocked) call: the validator returns before any DB access for this input shape.
    // Cast bypasses the JSDoc-inferred type: a malformed request body has no such guarantee at runtime.
    const result = (await validateProjectInps({ types: 'not-an-array' } as unknown as { types: string[] })) as {
      statusCode: number
      body: string
    }
    expect(result.statusCode).to.equal(403)
    expect(JSON.parse(result.body).writeErrors).to.deep.equal({ message: 'Types array is required.' })
  })

  it('@happy creates a project once its types are validated', async () => {
    const created = { _id: 'p1', types: ['frontend'] }
    const { addProject } = await esmock('../../api/services/projects/manipulateProjects.mjs', {
      '../../api/validators/projects_validations.mjs': {
        validateProjectInps: async () => ({ valid: true }),
      },
      '../../api/shared/helpers.mjs': {
        addRrcs: async () => created,
      },
    })

    expect(await addProject({ types: ['frontend'] })).to.deep.equal(created)
  })

  it('@regression returns an empty string instead of throwing when project validation fails', async () => {
    const { addProject } = await esmock('../../api/services/projects/manipulateProjects.mjs', {
      '../../api/validators/projects_validations.mjs': {
        validateProjectInps: async () => ({ writeErrors: { message: 'bad types' } }),
      },
    })

    expect(await addProject({ types: [] })).to.equal('')
  })

  it('@functional updates a project only once validation passes', async () => {
    const updated = { _id: 'p1', types: ['backend'] }
    const { updateProject } = await esmock('../../api/services/projects/manipulateProjects.mjs', {
      '../../api/validators/projects_validations.mjs': {
        validateProjectInps: async () => ({ valid: true }),
      },
      '../../api/shared/helpers.mjs': {
        updtRrcs: async () => updated,
      },
    })

    expect(await updateProject('p1', { types: ['backend'] })).to.deep.equal(updated)
  })
})
