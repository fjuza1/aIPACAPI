import { getAd } from '../shared/helpers.mjs'
import { LEVL, CAT_LIST, TYPES_LIST } from '../shared/config.mjs'
import { connectDbxClient } from '../shared/server.mjs'
//import {listFiles} from './files/driveFileManagement.mjs';
/**
 * Fetches a reference/lookup list by type (levels, categories, types, or drive files).
 *
 * @async
 * @param {'levels'|'categories'|'types'|'driveFiles'} type - Which reference list to retrieve.
 * @param {Object} [options={}] - Optional configuration.
 * @param {string} [options.folderId] - Folder id, used when `type === 'driveFiles'`.
 * @returns {Promise<Array<Object>|undefined>} The list of documents for the given type, or `undefined` if `type` is unrecognized.
 */
export const getLD = async (type, options = {}) => {
 const { folderId } = options

 let data
 switch (type) {
  case 'levels':
   data = await getAd(LEVL)
   break
  case 'categories':
   data = await getAd(CAT_LIST)
   break
  case 'types':
   data = await getAd(TYPES_LIST)
   break
  case 'driveFiles':
   //data = await listFiles(await connectDbxClient(), folderId);
   break
 }
 return data
}
