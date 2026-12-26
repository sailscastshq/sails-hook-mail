const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { afterEach, beforeEach, test } = require('node:test')

const SEND_PATH = require.resolve('../lib/private/mail/send')

let send
let viewsPath
let warnings
let renderedLayout

beforeEach(() => {
  viewsPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sails-hook-mail-'))
  fs.mkdirSync(path.join(viewsPath, 'layouts'))
  warnings = []
  renderedLayout = undefined

  const log = () => {}
  log.warn = (message) => warnings.push(message)

  global.sails = {
    config: {
      mail: {
        default: 'log',
        mailers: { log: { transport: 'log' } },
        from: {}
      },
      paths: { views: viewsPath },
      views: { extension: 'ejs' }
    },
    log,
    renderView: (template, { layout }) => {
      renderedLayout = layout
      return { intercept: async () => '' }
    }
  }

  // The helper reads `sails` when it is required, and only warns once.
  delete require.cache[SEND_PATH]
  const { fn, inputs: definitions } = require(SEND_PATH)
  const defaults = {}
  for (const [name, { defaultsTo }] of Object.entries(definitions)) {
    defaults[name] = defaultsTo
  }
  send = (inputs) =>
    fn({ ...defaults, mailer: 'log', template: 'hello', ...inputs })
})

afterEach(() => {
  fs.rmSync(viewsPath, { recursive: true, force: true })
  delete global.sails
})

function addLayout(fileName) {
  fs.writeFileSync(path.join(viewsPath, 'layouts', fileName), '')
}

test('uses the mail layout by default', async () => {
  addLayout('mail.ejs')
  addLayout('layout-email.ejs')
  await send()
  assert.equal(renderedLayout, '../layouts/mail')
  assert.equal(warnings.length, 0)
})

test('falls back to layout-email, warning once, when there is no mail layout', async () => {
  addLayout('layout-email.ejs')
  await send()
  await send()
  assert.equal(renderedLayout, '../layouts/layout-email')
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /deprecated/)
})

test('looks for layouts with the configured view extension', async () => {
  sails.config.views.extension = 'html'
  addLayout('mail.ejs')
  addLayout('layout-email.html')
  await send()
  assert.equal(renderedLayout, '../layouts/layout-email')
})

test('keeps the mail layout when neither file exists', async () => {
  await send()
  assert.equal(renderedLayout, '../layouts/mail')
  assert.equal(warnings.length, 0)
})

test('does not fall back when the caller passes a layout', async () => {
  addLayout('layout-email.ejs')
  await send({ layout: 'mail' })
  assert.equal(renderedLayout, '../layouts/mail')
  await send({ layout: false })
  assert.equal(renderedLayout, false)
  assert.equal(warnings.length, 0)
})

test('uses sails.config.mail.layout when the caller passes no layout', async () => {
  addLayout('layout-email.ejs')
  sails.config.mail.layout = 'newsletter'
  await send()
  assert.equal(renderedLayout, '../layouts/newsletter')
  await send({ layout: 'receipt' })
  assert.equal(renderedLayout, '../layouts/receipt')
  await send({ layout: false })
  assert.equal(renderedLayout, false)
  assert.equal(warnings.length, 0)
})

test('sails.config.mail.layout can disable layouts', async () => {
  addLayout('mail.ejs')
  sails.config.mail.layout = false
  await send()
  assert.equal(renderedLayout, false)
  await send({ layout: 'mail' })
  assert.equal(renderedLayout, '../layouts/mail')
})
