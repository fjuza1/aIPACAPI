import { PasswordValidator, isEmailValid } from '../shared/helpers.mjs';
export const validateRegistrationInputs = ({ email, password }) => {
    const errors = [];

    if (typeof email !== 'string') {
        errors.push({ name: 'email', message: email == null ? 'Email is required.' : 'Email must be a string.' });
    } else if (email.trim() === '') {
        errors.push({ name: 'email', message: 'Email is required.' });
    } else if (!isEmailValid(email)) {
        errors.push({ name: 'email', message: 'Email is not valid.' });
    }
    if (typeof password !== 'string') {
        errors.push({ name: 'password', message: password == null ? 'Password is required.' : 'Password must be a string.' });
    } else if (password.trim() === '') {
        errors.push({ name: 'password', message: 'Password is required.' });
    } else if (!PasswordValidator(password)) {
        errors.push({ name: 'password', message: 'Your password must be at least 8 characters long, contain at least one number and have a mixture of uppercase and lowercase letters.' });
    }
    return { errors };
};
export const validateUpdateRoleInputs = (user, role) => {
    const errors = [];
    if (typeof user?.id !== 'string' || user.id.trim() === '') errors.push({ name: 'user', message: 'User with a valid ID is required.' });
    if (typeof role !== 'string' || role.trim() === '') errors.push({ name: 'role', message: 'Role is required and must be a non-empty string.' });
    return { errors };
};
export const validateUserExists = (user) => {
    const errors = [];
    if (!user) {
        errors.push({ name: 'registration', message: 'User registration failed' });
    } else if (!user.id) {
        errors.push({ name: 'registration', message: 'User registration failed: missing user ID' });
    }
    return errors;
};