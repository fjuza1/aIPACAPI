import { expect } from 'chai'
import esmock from 'esmock'

describe('Dropbox file sharing', () => {
  const settings = {
    access: 'viewer',
    allow_download: false,
    audience: 'public',
  }

  it('@security creates public viewer links with downloads disabled', async () => {
    let createArgs: unknown
    const dbx = {
      sharingListSharedLinks: async () => ({ result: { links: [] } }),
      sharingCreateSharedLinkWithSettings: async (args: unknown) => {
        createArgs = args
        return { result: { url: 'https://dropbox.example/shared' } }
      },
    }
    const { createSharedLink } = await esmock('../../api/services/files/filles.mjs', {
      '../../api/shared/server.mjs': { connectDbxClient: () => dbx },
    })

    expect(await createSharedLink('/portfolio/file.png', settings)).to.equal(
      'https://dropbox.example/shared'
    )
    expect(createArgs).to.deep.equal({
      path: '/portfolio/file.png',
      settings,
    })
  })

  it('@security updates existing shared links to disable downloads', async () => {
    let modifyArgs: unknown
    const dbx = {
      sharingListSharedLinks: async () => ({
        result: { links: [{ url: 'https://dropbox.example/shared' }] },
      }),
      sharingModifySharedLinkSettings: async (args: unknown) => {
        modifyArgs = args
      },
    }
    const { createSharedLink } = await esmock('../../api/services/files/filles.mjs', {
      '../../api/shared/server.mjs': { connectDbxClient: () => dbx },
    })

    expect(await createSharedLink('/portfolio/file.png', settings)).to.equal(
      'https://dropbox.example/shared'
    )
    expect(modifyArgs).to.deep.equal({
      url: 'https://dropbox.example/shared',
      settings,
    })
  })
})
