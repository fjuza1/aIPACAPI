export function netlifyIdentityCsp() {
    return {
        name: 'netlify-identity-csp',
        transform(code, id) {
            if (
                !/[\\/]node_modules[\\/]netlify-identity-widget[\\/]build[\\/]netlify-identity(?:-widget)?\.js$/.test(id)
            ) {
                return null
            }

            // The widget's legacy Webpack global lookup violates CSP in strict modules.
            const lookup = 'new Function("return this")()'
            if (code.split(lookup).length !== 2) {
                throw new Error(
                    'Netlify Identity global lookup changed; review the CSP compatibility transform.'
                )
            }
            return { code: code.replace(lookup, 'globalThis'), map: null }
        },
    }
}
