import GoTrue from 'gotrue-js';
import { admin } from '@netlify/identity'
import { AUTH, DEFAULT_SIGNUP_FIELDS, DEFAULT_ROLE } from '../../shared/config.mjs';
import { getSession, capitalise } from '../../shared/helpers.mjs';
import { validateRegistrationInputs, validateUpdateRoleInputs, validateUserExists } from '../../validators/identity_validator.mjs';
/**
 * Local-dev fallback only: netlify dev proxies Identity login to Netlify's hosted
 * GoTrue (which issues the JWT), but it does NOT populate `context.clientContext.user`
 * for this manual-cookie flow. So when Netlify hasn't verified the request (user
 * absent) we decode the nf_jwt cookie to recover the claims. Per the chosen local-dev
 * trade-off this SKIPS signature verification — it trusts whatever cookie is present.
 * Production must rely on the Netlify-verified `clientContext.user` (see resolveUser).
 * @param {string|undefined} token - The raw nf_jwt cookie value.
 * @returns {Object|undefined} The decoded JWT claims, or undefined if undecodable.
 */
const userFromCookie = token => getSession(token)?.payload

/**
 * Defensive expiry check on user claims.
 * @param {Object} user - User claims (from clientContext.user or a decoded cookie).
 * @returns {boolean} `true` when the user's `exp` claim is in the past.
 */
const userHasExpired = user =>
    Boolean(user?.exp) && Math.round(new Date().getTime() / 1000, 1) > user.exp

/**
 * Resolves the authenticated user from Netlify-verified claims or, in local
 * development only, from the `nf_jwt` cookie.
 * @param {Object|undefined} verifiedUser - User claims verified by Netlify.
 * @param {string|undefined} token - The raw `nf_jwt` cookie value.
 * @returns {Object|undefined} The verified or locally decoded user claims.
 */
export const resolveUser = (verifiedUser, token) =>
    verifiedUser ?? (process.env.NETLIFY_DEV === 'true' ? userFromCookie(token) : undefined)

/**
 * Validates a session from user claims.
 * @param {Object|undefined} user - Resolved user claims (see resolveUser).
 * @returns {{valid: boolean}} `{valid: true}` when present and unexpired, otherwise `{valid: false}`.
 */
export const validateSession = user => {
    if (!user || userHasExpired(user)) return { valid: false }
    else return { valid: true }
}
/**
 * Shapes the resolved user claims for the frontend session model.
 * @param {Object|undefined} user - Resolved user claims.
 * @returns {Object} `{valid: false}` when unauthenticated or expired; otherwise a
 * session model containing the user's `email`, `app_metadata`, `user_metadata`, and
 * token summary. The claim values are passed through and may be undefined.
 */
export const getUserFromSession = user => {
    if (!user || userHasExpired(user)) return { valid: false }
    const { email, app_metadata, user_metadata, exp } = user
    return {
        email,
        app_metadata,
        user_metadata,
        valid: true,
        token: {
            expires_at: exp ? new Date(exp * 1000) : undefined,
            valid: true,
            is_utc: false,
        },
    }
}
/**
 * Determines whether the request is authenticated and, for mutating methods, authorized
 * (i.e. not a `reader` role), from resolved user claims.
 * @param {Object|undefined} user - Resolved user claims (see resolveUser).
 * @param {string|undefined} httpMethod - The HTTP method (compared case-insensitively).
 * @returns {{authenticated: boolean, authorized?: boolean}}
 */
export const validateAccess = (user, httpMethod) => {
    const method = httpMethod?.toUpperCase()
    if (!user || userHasExpired(user)) return { authenticated: false }
    else if (
        (method === 'POST' || method === 'PUT' || method === 'DELETE') &&
        user.app_metadata?.roles?.some(role => role.toLowerCase() === 'reader')
    )
        return { authenticated: true, authorized: false }
    else return { authenticated: true, authorized: true }
}
/**
 * Retrieves the signature from a session token.
 * @param {string|undefined} token - The session token to decode.
 * @returns {string|undefined} The signature, or undefined if the token is invalid.
 */
export const getSignatureFromSession = token => {
    if (!token) return
    const decoded = getSession(token)
    return decoded?.signature
}
/**
 * Authenticates a user against Netlify Identity (GoTrue) with email/password.
 *
 * @async
 * @param {Object} credentials - The login credentials.
 * @param {string} credentials.email - The user's email address.
 * @param {string} credentials.password - The user's password.
 * @returns {Promise<Object>} The GoTrue session object (includes access/refresh tokens).
 * @throws {Error} If GoTrue rejects the credentials or the request fails.
 */
export const login = async ({ email, password }) => {
    const auth = new GoTrue({
        ...AUTH,
        setCookie: true
    });

    const session = await auth.login(email, password, true);

    // await updateRole(session, DEFAULT_ROLE);
    // if (auth.currentUser()) {
    //     await auth.currentUser().jwt(true);
    // }
    // return auth.currentUser();
    return session
};

/**
 * Registers a user with GoTrue.
 * @param {{email: string, password: string}} credentials The registration credentials.
 * @returns {Promise<{id: string, email: string, sent_at?: string}|{writeErrors: Array<Object>}>} The created user or
 * an object containing validation errors.
 * @throws {Error} If GoTrue signup or unexpected errors occur.
 */
export const registerUser = async ({ email, password }) => {
    const { errors } = validateRegistrationInputs({ email, password });
    if (errors.length > 0) {
        return { writeErrors: errors };
    }
    const auth = new GoTrue({
        ...AUTH,
        setCookie: true
    });
    const user = await auth.signup(email, password);
    return {
        id: user.id,
        email: user.email,
        sent_at: user.confirmation_sent_at,
    };
};
export const getUserByEmail = async (email) => {
    try {
        const existingUser = await admin.listUsers();
        const user = existingUser.find(u => u.email === email);
        return user;
    } catch (error) {
        throw error;
    }
}
/**
 * Assigns a role to a Netlify Identity user.
 * @param {Object} user - The Identity user; must contain a valid `id`.
 * @param {string} [role=DEFAULT_SIGNUP_FIELDS.role] - The role to assign.
 * @returns {Promise<Object|Array<{name: string, message: string}>>} The updated user or
 * validation/role-assignment errors.
 */
export const updateRole = async (user, role = DEFAULT_SIGNUP_FIELDS.role) => {
    const { errors } = validateUpdateRoleInputs(user, role)
    try {
        if (Array.isArray(errors) && errors.length > 0) return errors;

        // FIX: Always attach the role to app_metadata.roles as an array
        const updates = {
            app_metadata: {
                roles: [capitalise(role)]
            }
        };

        const updatedUser = await admin.updateUser(user.id, updates);
        return updatedUser;
    } catch (error) {
        throw error;
    }
};

/**
 * Deletes a Netlify Identity account.
 * @param {string} id - The Identity user ID.
 * @returns {Promise<Object|{writeErrors: Array<{name: string, message: string}>}>} The
 * deleted user or a structured deletion error.
 */
export const deleteAccount = async (id) => {
    try {
        return await admin.deleteUser(id);
    } catch (error) {
        throw error;
    }
};

/**
 * Retrieves a Netlify Identity user by ID.
 * @param {string} id - The Identity user ID.
 * @returns {Promise<Object|{writeErrors: Array<{name: string, message: string}>}>} The
 * user or a structured retrieval error.
 */
export const getUserAdmin = async (id) => {
    try {
        return await admin.getUser(id);
    } catch (error) {
        throw error;
    }
};

/**
 * Updates a Netlify Identity user.
 * @param {Object} user - The Identity user to update; must contain an `id`.
 * @param {{full_name?: string, role: string}} details - The profile details to apply.
 * @returns {Promise<Object|Array<{name: string, message: string}>|{writeErrors: Array<{name: string, message: string}>}>}
 * The updated user, a missing-role validation error, or a structured update error.
 */
export const updateUserDetails = async (user, { full_name, role }) => {
    if (!role) return [{ name: 'updateUserDetails', message: 'Role is required' }]
    try {
        // FIX: Ensure it correctly splits user data from security roles
        const updates = {
            user_metadata: { full_name },
            app_metadata: { roles: [capitalise(role)] }
        };

        return await admin.updateUser(user.id, updates);
    } catch (err) {
        throw err;
    }
};
/**
 * Fetches the signed-in user's profile using the session token.
 * @param {string} token - The authenticated user's access token.
 * @param {string} userId - The authenticated user's subject.
 * @returns {Promise<Object>} The user's Identity profile in API field names.
 */
export const getDefaultUserIdentity = async (token, userId) => {
    if (!token || typeof userId !== 'string' || !userId.trim()) {
        throw new Error('A session token and authenticated user ID are required.')
    }
    const response = await fetch(`${AUTH.APIUrl.replace(/\/+$/, '')}/user`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) throw new Error(`Identity user lookup failed with HTTP ${response.status}.`)
    const user = await response.json()
    if (!user || typeof user !== 'object' || user.id !== userId) {
        throw new Error('Identity user does not match the authenticated session.')
    }
    console.log(user)
    const { id, role, last_sign_in_at, created_at } = user
    const userMetadata = user.user_metadata ?? {}
    const appMetadata = user.app_metadata ?? {}
    const fullName = userMetadata.full_name ?? userMetadata.name
    const roles = appMetadata.roles
    return {
        id,
        name: typeof fullName === 'string' ? fullName : undefined,
        role,
        roles: Array.isArray(roles) && roles.every(role => typeof role === 'string') ? roles : undefined,
        user_metadata: userMetadata,
        app_metadata: appMetadata,
        last_sign_in_at,
        created_at
    }
};