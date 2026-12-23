import { cwd } from 'node:process'
import _path from 'node:path'
import { base_response_object, REQ_HEADERS } from './config.mjs'
/**
 * Heuristically determines whether a MongoDB error originated from an Atlas-hosted
 * deployment (as opposed to a generic/local server), by inspecting response headers,
 * error codeName, and server address.
 *
 * @param {Object} err - The error/response-like object to inspect.
 * @param {Object} [err.headers] - Headers object exposing a `get`/`has` API (e.g. Fetch Headers).
 * @param {Object} [err.errorResponse] - MongoDB error response payload.
 * @param {string} [err.serverAddress] - The server address reported by the driver.
 * @param {string} [err.address] - Alternate address field reported by the driver.
 * @returns {boolean} `true` if the error appears to come from MongoDB Atlas.
 */
const isAtlas = err => {
  // 1. Check HTTP Headers (Data API / App Services)
  const serverHeader = err?.headers?.get?.('server') || ''
  const errorResponse = err?.errorResponse
  if (errorResponse?.codeName?.toLowerCase()?.startsWith('atlas')) return true
  if (serverHeader.toLowerCase().includes('mongo')) return true

  if (errorResponse?.codeName?.toLowerCase()) return true

  // 2. Check Service Version (Atlas Data API specific)
  if (err?.headers?.has?.('x-mongodb-service-version')) return true

  // 3. Check Driver Address (Standard Connection)
  const address = err?.serverAddress || err?.address || ''
  if (address.includes('.mongodb.net')) return true

  return false
}

/**
 * Handles database errors and returns a formatted response object
 * @param {number} code - The error code from the database (e.g., 121, 18, 13, 8)
 * @param {Object} err - The error object containing error details and response information
 * @param {Object} err.errorResponse - The database error response object
 * @param {number} err.errorResponse.code - The error code
 * @param {string} err.errorResponse.errmsg - The error message
 * @param {Object} err.errorResponse.errInfo - Additional error information
 * @param {Object} err.errorResponse.errInfo.details - Error details object
 * @param {Array} err.errorResponse.errInfo.details.schemaRulesNotSatisfied - Schema validation errors
 * @param {string} err.message - General error message
 * @param {string} location_name - The name of the database where the error occurred
 * @returns {Object} Response object with statusCode, headers, and JSON body containing error details
 * @returns {number} return.statusCode - HTTP status code (400 for validation, 401 for auth, 500 for server errors)
 * @returns {Object} return.headers - Response headers
 * @returns {string} return.body - JSON stringified response body with error information
 */
export const handleDBCodeErrors = (code, err, location_name = 'DB_Error') => {
  const res400 = base_response_object.fail
  let res
  const details =
    err?.errorResponse?.errInfo?.details?.schemaRulesNotSatisfied || []
  switch (code) {
    case 121:
      res = {
        statusCode: res400.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...res400,
          validationError: true,
          code: err?.errorResponse?.code,
          reason: err?.errorResponse?.errmsg,
          details,
          location_name,
        }),
      }
      break
    case 18:
    case 13:
      res = {
        statusCode: base_response_object.unauth.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.unauth,
          authError: true,
          code: err.code,
          location_name,
        }),
      }
      break
    case 73:
      res = {
        statusCode: base_response_object.conflicts.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.conflicts,
          code: err.code,
          error: `${err.message}`,
          location_name,
        }),
      }
      break
    case 8000:
      res = {
        statusCode: base_response_object.unauth.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.unauth,
          code: err.code,
          error: `${err.message ?? base_response_object.unauth.msg} Please verify and update your connection string or check your network connection.`,
          location_name,
        }),
      }
      break
    case 11000:
      res = {
        statusCode: base_response_object.conflicts.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.conflicts,
          code: err.code,
          error: `${err.message ?? base_response_object.conflicts.msg}`,
          location_name,
        }),
      }
      break
    default:
      res = {
        statusCode: base_response_object.serverError.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.serverError,
          code,
          error: 'Unknown MongoDB server error.',
          location_name,
        }),
      }
      break
  }
  return res
}
/**
 * Builds a standardized HTTP error response for generic (non-DB) API errors.
 *
 * Looks up a matching entry in `base_response_object` by the error's `status`
 * code; falls back to a 400 (`fail`) response when `status === 400`, or omits
 * a response entirely for non-`Error` inputs.
 *
 * @param {Error & {status?: number}} err - The error to translate into a response.
 * @param {string} location_name - Identifier describing where the error occurred, included in the response body.
 * @returns {{statusCode: number, headers: Object, body: string}|undefined} The standardized HTTP response, or `undefined` if `err` is not an `Error`.
 */
export const handleAPIErrors = (err, location_name) => {
  let res
  if (err instanceof Error) {
    const statusCode = err?.status
    const error = err ?? err?.error ?? err?.code
    const responses = Object.values(base_response_object).find(
      res => res.sts === statusCode
    )
    if (statusCode === 400)
      return {
        statusCode,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.fail,
          error: err?.json?.error_description ?? err?.json?.msg ?? err.message,
          location_name,
        }),
      }
    else
      return {
        statusCode: responses?.sts ?? 500,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...responses,
          error,
          location_name,
        }),
      }
  }
}
/**
 * Handles HTTP responses for database operations with standardized formatting
 * @param {string} location_name - The name of the database being accessed
 * @param {Object} data - The data object containing operation results
 * @param {number} [data.deletedCount] - Number of deleted documents (for delete operations)
 * @param {Array} [data.writeErrors] - Array of write errors from bulk operations
 * @param {Object} [options={}] - Configuration options for response handling
 * @param {string} [options.req='get'] - HTTP request method (get, post, put, delete)
 * @param {Error} [options.error] - Error object for generic runtime errors
 * @param {Error} [options.err] - Error object containing database or operation errors
 * @param {number} [options.err.code] - Database error code
 * @param {Object} [options.err.errorResponse] - Database error response object
 * @param {string} [options.err.message] - Error message
 * @param {string} [options.err.stackTrace] - Stack trace for debugging
 * @param {boolean} [options.noResource=false] - Flag indicating resource not found
 * @returns {Object} Standardized HTTP response object
 * @returns {number} return.statusCode - HTTP status code
 * @returns {Object} return.headers - Response headers
 * @returns {string} return.body - JSON stringified response body with status, message, data, and location_name
 */
const handleRes = (location_name, data, options = {}) => {
  let baseResponse
  const res400 = base_response_object.fail
  let { req, error, err, noResource, isBase64Encoded } = options
  const responseCode =
    err?.errorResponse?.code ?? err?.status ?? err?.code === 23 ?? err?.code
  const isDB = isAtlas(err)
  if (!req) req = 'get'
  if (noResource) {
    return {
      statusCode: base_response_object.unknown.sts,
      headers: REQ_HEADERS,
      body: JSON.stringify({
        ...base_response_object.unknown,
        location_name,
      }),
    }
  } else if (responseCode) {
    if (isDB) return handleDBCodeErrors(responseCode, err, location_name)
    return handleAPIErrors(err, 'API error')
  } else {
    const isRedirect =
      data?.statusCode && [301, 302, 303, 307, 308].includes(data.statusCode)
    const hasData =
      data &&
      !data?.writeErrors &&
      typeof data?.deletedCount !== 'number' &&
      !isRedirect
    // ✅ Successful response
    if (hasData) {
      baseResponse =
        req.toLowerCase() === 'post'
          ? base_response_object.ok_add
          : req.toLowerCase() === 'put'
            ? base_response_object.ok_update
            : base_response_object.ok

      return {
        statusCode: baseResponse.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...baseResponse,
          ...{
            [location_name.endsWith('s') && !Array.isArray(data)
              ? location_name.slice(0, -1)
              : location_name]: data,
          },
          location_name,
        }),
      }
    }

    // ✅ Delete result
    else if (typeof data?.deletedCount === 'number') {
      baseResponse =
        data.deletedCount > 0
          ? base_response_object.ok_delete
          : base_response_object.ok_not_found

      return {
        statusCode: baseResponse.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...baseResponse,
          deletedCount: data.deletedCount,
          location_name,
        }),
      }
    }
    // ✅ Redirect response when applicable onlly if no other data is present
    else if (isRedirect) {
      const location = data.headers?.Location || data.headers?.location
      if (location && location.trim() !== '') {
        return {
          statusCode: data.statusCode,
          headers: {
            'Content-Type': 'application/json',
            Location: location,
          },
          body: '',
        }
      }
      // If no valid location, return error
      return {
        statusCode: base_response_object.fail.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.fail,
          error: 'Redirect attempted but no valid location provided',
          location_name,
        }),
      }
    }
    // ✅ Write errors from bulk operations
    else if (
      data?.writeErrors ||
      (Array.isArray(data?.writeErrors) && data?.writeErrors.length > 0)
    ) {
      return {
        statusCode: base_response_object.operationRefused.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.operationRefused,
          writeErrors: data.writeErrors,
          location_name,
        }),
      }
    }
    // 💥 Database/Other validation error
    else if (!err?.errorResponse && !err?.code && !error) {
      return {
        statusCode: res400.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...res400,
          err: err?.message,
          location_name,
        }),
      }
    }

    // 💥 Generic server/runtime error
    else if (error && err) {
      return {
        statusCode: base_response_object.serverError.sts,
        headers: REQ_HEADERS,
        body: JSON.stringify({
          ...base_response_object.serverError,
          error: err.message || String(err),
          stackTrace: err.stackTrace,
          location_name,
        }),
      }
    }
  }
}
export default handleRes
