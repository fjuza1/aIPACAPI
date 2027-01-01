import handleRes from './shared/resHandler.mjs'
import { BDN, parseBody, delRsrc } from './shared/helpers.mjs'
import {
  db_skills,
  db_journey,
  db_projects,
  db_certs,
  base_response_object,
  REQ_HEADERS
} from './shared/config.mjs'
import {
  validateSession,
  getUserFromSession,
  getDefaultUserIdentity,
  getSignatureFromSession,
  validateAccess,
  resolveUser,
  login,
  registerUser,
  deleteAccount,
  updateRole
} from './services/identity/session.mjs'
import { getSks, getSk } from './services/skills/get_skills.mjs'
import { addSkill, updateSkill } from './services/skills/manipulateSkills.mjs'
import { getJns, getJn } from './services/journeys/get_journeys.mjs'
import { getPJs, getPJ } from './services/projects/get_projects.mjs'
//import {sendDriveFile} from './services/files/driveFileManagement.mjs';
import { deleteFileFromDbx } from './services/files/filles.mjs'
import { sendDbxFile } from './services/files/driveFileManagement.mjs'

import { getLD } from './services/lists.mjs'

import { addJourney, updateJourney } from './services/journeys/manipulateJourneys.mjs'
import { addProject, updateProject } from './services/projects/manipulateProjects.mjs'

/**
 * Netlify Function entry point — single handler dispatching all API routes.
 *
 * Routes are resolved from `queryStringParameters.type`/`.action` combined with
 * `httpMethod`. Requests other than `type === 'user'` are gated behind
 * `validateAccess` (401 if unauthenticated, 403 if authenticated but unauthorized).
 *
 * @async
 * @param {Object} event - The Netlify Function event object.
 * @param {string} event.httpMethod - The HTTP method of the request (GET/POST/PUT/DELETE).
 * @param {Object} [event.queryStringParameters] - Query string params, expects `type`, `action`, `id`.
 * @param {string} event.body - The raw (possibly base64-encoded) request body.
 * @param {boolean} event.isBase64Encoded - Whether `body` is base64-encoded (e.g. multipart uploads).
 * @param {Object} event.headers - The request headers, used for auth/cookie validation.
 * @returns {Promise<Object>} A standardized HTTP response object (`statusCode`, `headers`, `body`)
 * produced by `handleRes`, or a 404/500 response for unmatched routes/errors.
 */
export async function handler(event, context) {
  const { httpMethod, queryStringParameters, body, isBase64Encoded, headers, rawQuery } =
    event
  try {
    let parsedBody
    const requestMethod = httpMethod ?? event.request?.method ?? event.method
    const { type, action, id } = queryStringParameters || {}
    const token = headers?.cookie?.match(/(?:^|;\s*)nf_jwt=([^;]+)/)?.[1] ?? ''
    const secureCookie = headers?.['x-forwarded-proto'] === 'https' ? '; Secure' : ''
    // Prefer Netlify's verified user (production); fall back to decoding the cookie
    // locally (netlify dev doesn't populate clientContext.user for this flow).
    const isNonDBQuery = (process.env.NON_DB_RAWQUERY ?? '')
      .split(',')
      .map(q => q.trim())
      .includes(rawQuery)
    const user = resolveUser(context?.clientContext?.user, token)
    const isPublicUserAction =
      type === 'user' &&
      ((requestMethod === 'POST' && ['login', 'register', 'logout'].includes(action)) ||
        (requestMethod === 'GET' && action === 'sessionValidity'))

    if (!isNonDBQuery && !isPublicUserAction) {
      const { authenticated, authorized } = validateAccess(user, requestMethod)
      if (!authenticated)
        return {
          statusCode: base_response_object.unauth.sts,
          headers: REQ_HEADERS,
          body: JSON.stringify(base_response_object.unauth),
        }
      if (authorized === false)
        return {
          statusCode: base_response_object.operationRefused.sts,
          headers: REQ_HEADERS,
          body: JSON.stringify(base_response_object.operationRefused),
        }
    }
    if (!isBase64Encoded && body) parsedBody = parseBody(body)
    // Session-inspection endpoints are method-agnostic (read-only); login/logout stay POST-only below.
    if (type === 'user') {
      const { authenticated } = validateAccess(user, requestMethod)
      if (!authenticated || !token || typeof user.sub !== 'string' || !user.sub.trim())
        return {
          statusCode: base_response_object.unauth.sts,
          headers: REQ_HEADERS,
          body: JSON.stringify(base_response_object.unauth),
        }
      if (action === 'sessionValidity')
        return handleRes('session', validateSession(user))
      if (action === 'user_details')
        return handleRes('user', getUserFromSession(user));
      if (action === 'get_user') {
        const identity = await getDefaultUserIdentity(token, user.sub)
        return handleRes('user', identity, { req: requestMethod })
      }
      if (action === 'signature')
        return handleRes('signature', getSignatureFromSession(token))
    }
    switch (requestMethod) {
      case 'GET':
        //if(action === 'drive_file') return await getDriveFileDetails(event);
        if (type === 'skills') {
          if (action === 'list_skills') return handleRes(db_skills, await getSks())
          if (action === `skill`) {
            const skill = await getSk(id)
            return handleRes('skills', skill)
          }
        }
        if (type === 'projects') {
          if (action === 'list_projects')
            return handleRes(db_projects, await getPJs())
          if (action === 'project') {
            const project = await getPJ(id)
            return handleRes('project', project)
          }
        }
        if (type === 'list') {
          if (action === 'list_levels')
            return handleRes('levels', await getLD('levels'))
          if (action === 'list_categories')
            return handleRes('categories', await getLD('categories'))
          if (action === 'list_types')
            return handleRes('types', await getLD('types'))
        }
        if (type === db_journey) {
          if (action === 'list_journeys')
            return handleRes('journeys', await getJns())
          if (action === db_journey) {
            const journey = await getJn(id)
            return handleRes('journey', journey)
          }
        }
        break
      case 'POST':
        if (type === 'user') {
          if (action === 'login') {
            const { email, password } = parsedBody
            const session = await login({ email, password })
            const accessToken = session?.token?.access_token
            if (!accessToken)
              return handleRes('session', undefined, {
                err: new Error('Login succeeded but no access token was issued.'),
              })
            const expires = session?.token?.expires_at
              ? new Date(session.token.expires_at).toUTCString()
              : new Date(Date.now() + 3600 * 1000).toUTCString()
            const response = handleRes('session', { authenticated: true }, { req: 'POST' })
            response.headers = {
              ...response.headers,
              'Set-Cookie': `nf_jwt=${accessToken}; Path=/; HttpOnly; SameSite=Strict${secureCookie}; Expires=${expires}`,
            }
            return response
          }
          if (action === 'register') {
            const registration = await registerUser(parsedBody)
            const response = handleRes('user', registration, { req: 'POST' })
            return response
          }
          if (action === 'logout') {
            const response = handleRes('session', { authenticated: false }, { req: 'POST' })
            response.headers = {
              ...response.headers,
              'Set-Cookie': `nf_jwt=; Path=/; HttpOnly; SameSite=Strict${secureCookie}; Expires=${new Date(0).toUTCString()}`,
            }
            return response
          }
        }
        if (action === 'addJourney') {
          const journey = await addJourney(parsedBody)
          return handleRes('journey', journey, { req: httpMethod })
        }
        if (action === 'addSkill')
          return handleRes('skills', await addSkill(parsedBody), {
            req: httpMethod,
          })
        if (action === 'addProject')
          return handleRes('project', await addProject(parsedBody), {
            req: httpMethod,
          })
        if (action === 'uploadFile' && type === 'skills') {
          const skillFile = await sendDbxFile(event)
          return handleRes('skill', skillFile, { req: httpMethod })
        }
        break
      case 'PUT':
        if (action === 'updateJourney')
          return handleRes('journey', await updateJourney(id, parsedBody), {
            req: httpMethod,
          })
        if (action === 'updateSkill')
          return handleRes('skill', await updateSkill(id, parsedBody), {
            req: httpMethod,
          })
        if (action === 'updateProject') {
          const updatedProject = await updateProject(id, parsedBody)
          return handleRes('project', updatedProject, { req: httpMethod })
        }
        break
      case 'DELETE':
        if (type === 'user') {
          if (action === 'deleteAccount') {
            const { authenticated } = validateAccess(user, requestMethod)
            if (!authenticated)
              return {
                statusCode: base_response_object.unauth.sts,
                headers: REQ_HEADERS,
                body: JSON.stringify(base_response_object.unauth),
              }
            if (typeof id !== 'string' || !id || user.sub !== id)
              return {
                statusCode: base_response_object.operationRefused.sts,
                headers: REQ_HEADERS,
                body: JSON.stringify(base_response_object.operationRefused),
              }
            const deletion = await deleteAccount(id)
            const response = handleRes(
              'user',
              deletion?.writeErrors ? deletion : { deletedCount: 1 },
              { req: requestMethod }
            )
            if (!deletion?.writeErrors) {
              response.headers = {
                ...response.headers,
                'Set-Cookie': `nf_jwt=; Path=/; HttpOnly; SameSite=Strict${secureCookie}; Expires=${new Date(0).toUTCString()}`,
              }
            }
            return response
          }
        }
        if (action === 'skills') return await BDN(db_skills)
        if (action === 'journeys') return await BDN(db_journey)
        if (action === 'projects') return await BDN(db_projects)
        if (action === 'file') return await deleteFileFromDbx(event)
        if (action === 'skill') return await delRsrc(db_skills, id)
        if (action === 'journey') return await delRsrc(db_journey, id)
        if (action === 'project') return await delRsrc(db_projects, id)
        break
      default:
        break
    }
    return handleRes(undefined, undefined, {
      noResource: true,
    })
  } catch (err) {
    console.error(err)
    return handleRes(undefined, undefined, {
      error: true,
      err: err,
    })
  }
}