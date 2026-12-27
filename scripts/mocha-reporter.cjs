const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { reporters } = require('mocha')
const HTMLReport = require('protractor-html-reporter')

class MochaReporter {
    constructor(runner, options) {
        const reporterOptions = options.reporterOptions || {}
        this.output = reporterOptions.output || path.join(
            process.env.MOCHA_JUNIT_DIR || 'test-results',
            `${process.env.MOCHA_REPORT_NAME || 'mocha'}.xml`
        )
        this.htmlDir = path.join(
            process.env.MOCHA_HTML_DIR || 'test-reports',
            path.basename(this.output, path.extname(this.output))
        )
        new reporters.Spec(runner, options)
        runner.on('fail', runnable => {
            // Root hooks may not have a file, but XUnit requires one for relative paths.
            if (!runnable.file) runnable.file = runnable.ctx?.currentTest?.file || ''
        })
        this.xunit = new reporters.XUnit(runner, {
            ...options,
            reporterOptions: { ...reporterOptions, output: this.output, showRelativePaths: true },
        })
    }

    done(failures, callback) {
        this.xunit.done(failures, () => {
            try {
                const xml = fs.readFileSync(this.output, 'utf8')
                if (!/<testsuite\b[^>]*>/.test(xml)) throw new Error('Mocha XML has no test suite.')
                const tests = (xml.match(/<testcase(?:\s|>)/g) || []).length
                const failed = (xml.match(/<failure(?:\s|>)/g) || []).length
                const skipped = (xml.match(/<skipped(?:\s|\/|>)/g) || []).length
                if (failed + skipped > tests) throw new Error('Mocha XML has invalid test counts.')
                const suite = xml.replace(/<testsuite\b[^>]*>/, tag => {
                    for (const [name, value] of Object.entries({ tests, failures: failed, errors: 0, skipped })) {
                        const attribute = new RegExp(`\\b${name}="-?\\d+"`)
                        if (!attribute.test(tag)) throw new Error(`Mocha XML has no ${name} count.`)
                        tag = tag.replace(attribute, `${name}="${value}"`)
                    }
                    return tag
                }).replace(/<failure>([^\r\n<]*)/g, (match, message) => `<failure message="${message}">${message}`)
                const junit = `<testsuites>\n${suite}</testsuites>\n`
                fs.writeFileSync(this.output, junit)
                const temporaryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aipac-html-report-'))
                try {
                    const htmlInput = path.join(temporaryDir, 'results.xml')
                    fs.writeFileSync(htmlInput, junit.replace(/&/g, '&amp;'))
                    new HTMLReport().from(htmlInput, {
                        reportTitle: 'Mocha test results',
                        outputPath: this.htmlDir,
                        testBrowser: 'node',
                    })
                } finally {
                    fs.rmSync(temporaryDir, { recursive: true, force: true })
                }
                const htmlPath = path.join(this.htmlDir, 'node-test-report.html')
                const html = fs.readFileSync(htmlPath, 'utf8')
                if (!html.includes('<head>')) throw new Error('Generated HTML has no head element.')
                fs.writeFileSync(htmlPath, html.replace('<head>', `<head>\n<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'">`))
                callback(failures)
            } catch (error) {
                console.error('Failed to generate test reports:', error.message)
                callback(failures || 1)
            }
        })
    }
}

module.exports = MochaReporter
