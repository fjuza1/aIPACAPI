import { expect } from 'chai'
import esmock from 'esmock'

// Journeys microservice: api/services/journeys/manipulateJourneys.mjs
describe('journeys service', () => {
  it('@happy creates a journey record', async () => {
    const created = { _id: 'j1', title: 'Started here' }
    const { addJourney } = await esmock('../../api/services/journeys/manipulateJourneys.mjs', {
      '../../api/shared/helpers.mjs': {
        addRrcs: async () => created,
      },
    })

    expect(await addJourney({ title: 'Started here' })).to.deep.equal(created)
  })

  it('@functional updates a journey record by id', async () => {
    const updated = { _id: 'j1', title: 'Updated' }
    const { updateJourney } = await esmock('../../api/services/journeys/manipulateJourneys.mjs', {
      '../../api/shared/helpers.mjs': {
        updtRrcs: async () => updated,
      },
    })

    expect(await updateJourney('j1', { title: 'Updated' })).to.deep.equal(updated)
  })

  it('@security passes through the "original record" write guard untouched', async () => {
    const guardResponse = { writeErrors: { message: 'You cannot update or remove the original data.' } }
    const { updateJourney } = await esmock('../../api/services/journeys/manipulateJourneys.mjs', {
      '../../api/shared/helpers.mjs': {
        updtRrcs: async () => guardResponse,
      },
    })

    expect(await updateJourney('j1', { title: 'Hack attempt' })).to.deep.equal(guardResponse)
  })
})
