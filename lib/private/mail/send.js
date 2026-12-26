const fs = require('node:fs')
const path = require('node:path')

const smtpTransportersByMailer = new Map()
const mailtrapClientsByCacheKey = new Map()
const resendClientsByMailer = new Map()

const DEFAULT_LAYOUT = 'mail'
const LEGACY_DEFAULT_LAYOUT = 'layout-email'
let hasWarnedAboutLegacyLayout = false

module.exports = {
  friendlyName: 'Send',

  description: 'Send mail.',

  inputs: {
    mailer: {
      type: 'string',
      description: 'The mailer to used.',
      extendedDescription:
        'The mailer should be configured properly in config/mails.js. If not specified, the default mailer in sails.config.mail.default will be used',
      defaultsTo: process.env.MAIL_MAILER || sails.config.mail.default
    },
    template: {
      description:
        'The relative path to an EJS template within our `views/emails/` folder -- WITHOUT the file extension.',
      extendedDescription:
        'Use strings like "foo" or "foo/bar", but NEVER "foo/bar.ejs" or "/foo/bar".  For example, ' +
        '"internal/contact-form" would send an email using the "views/emails/internal/contact-form.ejs" template.',
      example: 'reset-password',
      type: 'string'
    },

    templateData: {
      description:
        'A dictionary of data which will be accessible in the EJS template.',
      extendedDescription:
        'Each key will be a local variable accessible in the template.  For instance, if you supply ' +
        'a dictionary with a `friends` key, and `friends` is an array like `[{name:"Chandra"}, {name:"Mary"}]`),' +
        'then you will be able to access `friends` from the template:\n' +
        '```\n' +
        '<ul>\n' +
        '<% for (friend of friends){ %><li><%= friend.name %></li><% }); %>\n' +
        '</ul>\n' +
        '```' +
        '\n' +
        'This is EJS, so use `<%= %>` to inject the HTML-escaped content of a variable, `<%= %>` to skip HTML-escaping ' +
        'and inject the data as-is, or `<% %>` to execute some JavaScript code such as an `if` statement or `for` loop.',
      type: {},
      defaultsTo: {}
    },
    attachments: {
      type: 'ref',
      description: 'An array of attachment objects',
      defaultsTo: []
    },
    to: {
      description: 'The email address of the primary recipient.',
      extendedDescription:
        'If this is any address ending in "@example.com", then don\'t actually deliver the message. ' +
        'Instead, just log it to the console.',
      example: 'nola.thacker@example.com',
      required: true,
      isEmail: true
    },
    toName: {
      description: 'Name of the primary recipient as displayed in their inbox.',
      example: 'Nola Thacker'
    },
    subject: {
      description: 'The subject of the email.',
      example: 'Hello there.',
      defaultsTo: ''
    },
    from: {
      description:
        'An override for the default "from" email that\'s been configured.',
      example: 'anne.martin@example.com',
      isEmail: true,
      defaultsTo:
        sails.config.mail.from.address || process.env.MAIL_FROM_ADDRESS
    },

    fromName: {
      description: 'An override for the default "from" name.',
      example: 'Anne Martin',
      defaultsTo: sails.config.mail.from.name || process.env.MAIL_FROM_NAME
    },
    layout: {
      description:
        'Set to `false` to disable layouts altogether, or provide the path (relative ' +
        'from `views/layouts/`) to an override email layout.',
      extendedDescription:
        'If not specified, `sails.config.mail.layout` will be used, or `views/layouts/mail` if that is not set either. ' +
        'Apps that only have the older `views/layouts/layout-email` will keep using it, with a deprecation warning.',
      custom: (layout) => layout === false || typeof layout === 'string'
    },
    waitForAcknowledgement: {
      description:
        'Whether to wait for acknowledgement (response) that the email was successfully sent (or at least queued for sending) before returning.',
      extendedDescription:
        'Otherwise by default, this returns immediately and delivers the request to deliver this email in the background.',
      type: 'boolean',
      defaultsTo: false
    },
    text: {
      example: 'Hello world'
    },
    // Mailtrap transport specific options
    templateUuid: {
      type: 'string',
      description: 'The UUID of the template to use.'
    },
    templateVariables: {
      type: 'ref',
      description: 'An object with the variables to use in the template.'
    },
    category: {
      type: 'string',
      description: 'The category of the email.'
    },
    customVariables: {
      type: 'ref',
      description: 'An object with the custom variables to use in the email.'
    },
    testInboxId: {
      type: 'string',
      description: 'The ID of the test inbox to use.',
      defaultsTo: process.env.MAILTRAP_TEST_INBOX_ID
    },
    // SMTP and Resend transport specific options
    replyTo: {
      description: 'An email address that will appear on the Reply-To: field',
      example: 'example@example.com',
      defaultsTo: sails.config.mail.replyTo || process.env.MAIL_REPLY_TO
    },
    cc: {
      type: 'ref',
      description:
        'Comma separated list or an array of recipients email addresses that will appear on the Cc: field',
      defaultsTo: []
    },
    bcc: {
      type: 'ref',
      description:
        'Comma separated list or an array of recipients email addresses that will appear on the Bcc: field',
      defaultsTo: []
    },
    headers: {
      type: 'ref',
      description: 'An object of additional headers to include in the email.',
      default: {}
    },
    // Resend transport specific options
    react: {
      type: 'string',
      description: 'The React component used to write the message.'
    },
    scheduledAt: {
      type: 'string',
      description: 'Schedule email to be sent later.',
      extendDescription:
        'The date should be in language natural (e.g.: in 1 min) or ISO 8601 format (e.g: 2024-08-05T11:52:01.858Z).'
    }
  },

  exits: {
    success: {
      description: 'All done.'
    }
  },

  fn: async function ({
    mailer,
    template,
    templateData,
    layout,
    to,
    subject,
    from: fromAddress,
    fromName,
    text,
    attachments,
    // SMTP and Resend transport specific options
    replyTo,
    cc,
    bcc,
    headers,
    // Mailtrap transport specific options
    templateUuid,
    templateVariables,
    category,
    customVariables,
    testInboxId,
    // Resend transport specific options
    react,
    scheduledAt
  }) {
    if (template && /^(emails|views)\//.test(template)) {
      throw new Error(
        'The "template" that was passed in to `send()` was prefixed with\n' +
          '`emails/` or `views/` -- but that part is supposed to be omitted.  Instead, please\n' +
          'just specify the path to the desired email template relative from `views/emails/`.\n' +
          'For example:\n' +
          "  template: 'reset-password'\n" +
          'Or:\n' +
          "  template: 'admin/contact-form'\n" +
          'Legacy names like `email-reset-password` are also supported.\n' +
          " [?] If you're unsure or need advice, see https://sailsjs.com/support"
      )
    } //•
    // Determine appropriate email layout and template to use.
    if (layout === undefined) {
      layout = getDefaultLayout()
    }
    const emailTemplatePath = path.join('emails/', template)
    const emailTemplateLayout = layout
      ? path.relative(
          path.dirname(emailTemplatePath),
          path.resolve('layouts/', layout)
        )
      : false
    // Compile HTML template.
    // > Note that we set the layout, provide access to core `url` package (for
    // > building links and image srcs, etc.)
    const url = require('url')
    const html = await sails
      .renderView(emailTemplatePath, {
        layout: emailTemplateLayout,
        url,
        ...templateData
      })
      .intercept((err) => {
        err.message =
          'Could not compile view template.\n' +
          '(Usually, this means the provided data is invalid, or missing a piece.)\n' +
          'Details:\n' +
          err.message
        return err
      })
    switch (sails.config.mail.mailers[mailer]?.transport) {
      case 'smtp':
        const nodemailer = getModule('nodemailer')
        const smtpTransportConfig = {
          host:
            sails.config.mail.mailers[mailer]?.host || process.env.MAIL_HOST,
          port:
            sails.config.mail.mailers[mailer]?.port || process.env.MAIL_PORT,
          secure:
            sails.config.mail.mailers[mailer]?.secure ||
            process.env.MAIL_SECURE ||
            false,
          auth: {
            user:
              sails.config.mail.mailers[mailer]?.username ||
              process.env.MAIL_USERNAME,
            pass:
              sails.config.mail.mailers[mailer]?.password ||
              process.env.MAIL_PASSWORD
          }
        }
        const transporter = getSmtpTransporter(mailer, () =>
          nodemailer.createTransport({ ...smtpTransportConfig })
        )
        const smtpMail = {
          from: {
            name: fromName,
            address: fromAddress
          },
          to,
          subject,
          text,
          html,
          cc,
          bcc,
          replyTo,
          attachments,
          headers
        }
        const smtpInfo = await transporter.sendMail({ ...smtpMail })
        sails.log.debug('Email sent: %s', smtpInfo.messageId)
        break
      case 'mailtrap':
        const { MailtrapClient } = getModule('mailtrap')
        testInboxId = testInboxId
          ? testInboxId
          : sails.config.mail.mailers[mailer]?.testInboxId
        const mailtrapClientOptions = {
          token:
            sails.config.mail.mailers[mailer]?.token ||
            process.env.MAILTRAP_TOKEN,
          testInboxId,
          accountId:
            sails.config.mail.mailers[mailer]?.accountId ||
            process.env.MAILTRAP_ACCOUNT_ID
        }
        const mailtrap = getMailtrapClient(
          mailer,
          testInboxId,
          () => new MailtrapClient({ ...mailtrapClientOptions })
        )
        const mailtrapMail = {
          category,
          from: { name: fromName, email: fromAddress },
          to: [{ email: to }],
          subject,
          text,
          html,
          attachments,
          template_uuid: templateUuid,
          template_variables: templateVariables,
          custom_variables: customVariables
        }

        const mailtrapInfo = testInboxId
          ? await mailtrap.testing.send({ ...mailtrapMail })
          : await mailtrap.send({ ...mailtrapMail })

        sails.log.debug('Email sent: %s', mailtrapInfo.message_ids.join(', '))
        break
      case 'resend':
        const { Resend } = getModule('resend')
        const apiKey =
          sails.config.mail.mailers[mailer]?.apiKey ||
          process.env.RESEND_API_KEY
        const resend = getResendClient(mailer, () => new Resend(apiKey))
        const resendMail = {
          from: `${fromName} <${fromAddress}>`,
          replyTo,
          to,
          subject,
          html,
          text,
          cc,
          bcc,
          attachments,
          react,
          scheduledAt,
          headers
        }
        const resendInfo = await resend.emails.send({ ...resendMail })
        sails.log.debug('Email sent: %s', resendInfo.id)
        break
      case 'log':
        const logMessage = `
          Mailer is set to log so Sails is logging the email:
          -=-=-=-=-=-=-=-=-=-=-=-=-= Email log -=-=-=-=-=-=-=-=-=-=-=-=-=
          To: ${to}
          Subject: ${subject}

          Body:
          ${html}
          -=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-=-
        `
        sails.log(logMessage)
        break
      default:
        break
    }
    return {}
  }
}

/**
 * @typedef {function(string): any} GetModuleFunction
 */

/**
 * Get the required module by name.
 * @param {string} moduleName - The name of the module to require.
 * @returns {any} The required module.
 * @throws {Error} When the module is not installed.
 */
function getModule(moduleName) {
  try {
    return require(moduleName)
  } catch (error) {
    throw new Error(
      `The transport you've specified for the current mailer needs the ${moduleName} NPM package but it is not installed. Please run "npm install ${moduleName}" to install it.`
    )
  }
}

/**
 * Get the layout to use when the caller did not pass one.
 * Falls back to the pre-0.2.2 default if that is the only one the app has.
 * @returns {string|false} The layout, relative from `views/layouts/`, or `false` for none.
 */
function getDefaultLayout() {
  if (sails.config.mail.layout !== undefined) {
    return sails.config.mail.layout
  }

  if (layoutExists(DEFAULT_LAYOUT) || !layoutExists(LEGACY_DEFAULT_LAYOUT)) {
    return DEFAULT_LAYOUT
  }

  if (!hasWarnedAboutLegacyLayout) {
    hasWarnedAboutLegacyLayout = true
    const { extension } = sails.config.views
    sails.log.warn(
      `The default email layout is now \`${DEFAULT_LAYOUT}\`, but this app only has \`${LEGACY_DEFAULT_LAYOUT}\`, so that is being used instead.\n` +
        `This fallback is deprecated. Please rename \`views/layouts/${LEGACY_DEFAULT_LAYOUT}.${extension}\` to \`views/layouts/${DEFAULT_LAYOUT}.${extension}\`.`
    )
  }

  return LEGACY_DEFAULT_LAYOUT
}

function layoutExists(layout) {
  const { paths, views } = sails.config
  return fs.existsSync(
    path.join(paths.views, 'layouts', `${layout}.${views.extension}`)
  )
}

function getSmtpTransporter(mailer, createTransporter) {
  if (!smtpTransportersByMailer.has(mailer)) {
    smtpTransportersByMailer.set(mailer, createTransporter())
  }

  return smtpTransportersByMailer.get(mailer)
}

function getMailtrapClient(mailer, testInboxId, createClient) {
  const cacheKey = `${mailer}:${testInboxId || ''}`

  if (!mailtrapClientsByCacheKey.has(cacheKey)) {
    mailtrapClientsByCacheKey.set(cacheKey, createClient())
  }

  return mailtrapClientsByCacheKey.get(cacheKey)
}

function getResendClient(mailer, createClient) {
  if (!resendClientsByMailer.has(mailer)) {
    resendClientsByMailer.set(mailer, createClient())
  }

  return resendClientsByMailer.get(mailer)
}
