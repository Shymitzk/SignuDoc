// Shared signer catalogue. English defines the keys; translations may be partial.
// Sent envelopes keep their own language and each signer keeps theirs.

export const SIGNER_LANGUAGES = ["en", "es"] as const;

export type SignerLocale = (typeof SIGNER_LANGUAGES)[number];

export const en = {
  "approval.intro":
    "{sender} asks you to review “{title}” and approve or reject it. You have nothing to fill in, and nothing of yours is added to the document.",
  "approval.invitation.subject":
    '{sender} requested your approval on "{title}"',
  "approval.cta": "Review and approve or reject the document",
  "approval.ctaText": "Review and approve or reject the document here:",
  "approval.noAccount": "You do not need a {product} account to approve.",
  "approval.reminder.auto.subject":
    'Reminder: {sender} is waiting for your approval on "{title}"',
  "approval.reminder.manual.subject":
    '{sender} sent you a reminder to approve "{title}"',
  "approval.reminder.auto.intro":
    '{sender} is still waiting for your approval on "{title}", sent through {product}.',
  "approval.reminder.manual.intro":
    '{sender} sent you a reminder to approve "{title}" through {product}.',
  "approval.done": 'Your approval has been recorded for "{title}".',
  "approval.reject": "Reject",
  "approval.approve": "Approve",
  "approval.role": "Approver",
  "approval.rejected.title": "You rejected this document",
  "approval.rejected.description":
    "Your rejection has been recorded and the sender has been told. No further action is needed, and this link no longer opens the document.",
  "approval.finish.description": 'You are approving "{title}" from {sender}.',
  "approval.finish.title": "Approve this document?",
  "approval.finish.confirm":
    "By clicking Approve, you confirm that you reviewed this document and approve it. Your approval is recorded in its audit trail and certificate. You place no signature on the document.",
  "approval.approving": "Approving...",
  "approval.consent.description":
    '{sender} sent you "{title}" to review and approve electronically.',
  "approval.consent.title": "Before you approve",
  "approval.reject.description":
    "The sender ({sender}) will be notified that you rejected it. This ends the envelope for everyone and cannot be undone.",
  "approval.reject.title": "Reject this document?",
  "approval.rejecting": "Rejecting...",
  "certificate.signersApprovers": "Signers and approvers",
  "certificate.approverNote":
    "Approvers reviewed the document and approved or rejected it. They placed no signature and nothing of theirs is stamped on the document.",
  "certificate.approvals": "Approvals",
  "certificate.approvedBy": "Approved by {who} at {date}",
  "certificate.rejectedBy": "Rejected by {who} at {date}{reason}",
  "certificate.approvedAt": "Approved at {date}",
  "certificate.rejectedAt": "Rejected at {date}",
  "certificate.approvalWaiting": "Awaiting approval",
  "certificate.approvalWaitingVoided":
    "Awaiting approval when envelope was voided",
  "certificate.approvalWaitingDeclined":
    "Awaiting approval when envelope was declined",
  "certificate.approvedIp": "Approved from IP {ip}",
  "live.remaining": {
    one: "{count} required field remaining",
    other: "{count} required fields remaining",
  },
  "email.voided.signedNote":
    "The signing process has been canceled, so the document you signed will not be completed. No further action is needed.",
  "email.ctaText": "Review and sign the document here:",
  "privacy.lastUpdated": "Last updated {date}",
  "state.completed.title": "This envelope has been completed",
  "state.completed.body":
    "Everyone has signed this document. No further action is needed.",
  "certificate.title": "SignuDoc Certificate of Completion",
  "certificate.auditTitle": "SignuDoc Audit Certificate",
  "certificate.id": "Envelope ID: {value}",
  "certificate.document": "Document title: {value}",
  "certificate.source": "Source PDF: {value}",
  "certificate.sourceHash": "Source document hash: {value}",
  "certificate.signedHash": "Signed document SHA-256: {value}",
  "certificate.auditHash": "Audit trail fingerprint (SHA-256): {value}",
  "certificate.status": "Status: {value}",
  "certificate.signers": "Signers",
  "certificate.parallel":
    "Signers with the same number were asked to sign at the same time. Each number started once everyone with the number before it had signed.",
  "certificate.cc": "Copy recipients",
  "certificate.ccNote":
    "Sent a copy of the finished document. They did not sign it.",
  "certificate.events": "Audit events",
  "certificate.check": "How to check this record",
  "certificate.checkBody":
    "The signed document and this certificate are each sealed with a digital signature. A PDF reader shows the seal as valid only if the file has not changed since it was sealed. The SHA-256 values above can also be checked on this site's Verify page.",
  "certificate.completed": "Completed",
  "certificate.declined": "Declined",
  "certificate.voided": "Voided",
  "certificate.sent": "Sent",
  "certificate.draft": "Draft",
  "certificate.completedAt": "Completed at",
  "certificate.declinedAt": "Declined at",
  "certificate.voidedAt": "Voided at",
  "certificate.recordedAt": "Recorded at",
  "certificate.signedAt": "Signed at {date}",
  "certificate.signerDeclinedAt": "Declined at {date}",
  "certificate.waitingVoided": "Awaiting signature when envelope was voided",
  "certificate.waitingDeclined":
    "Awaiting signature when envelope was declined",
  "certificate.waiting": "Awaiting signature",
  "certificate.notReached": "Not reached",
  "certificate.language": "Language: {language}",
  "certificate.statement": "Consent statement: {statement}",
  "certificate.identified": "Identified by: {methods}",
  "certificate.link": "possession of the emailed signing link",
  "certificate.agreed":
    "Agreed to use electronic records and signatures at {date}{version}",
  "certificate.version": " (disclosure {version})",
  "certificate.adopted": "Signature adopted by: {methods}",
  "certificate.ip": "Signed from IP {ip}",
  "certificate.qualified": "a qualified electronic signature",
  "certificate.advanced": "an advanced electronic signature",
  "certificate.through": " through {provider}",
  "certificate.provider":
    "Signed with {level}{provider}{method}; the signature is in the signed PDF",
  "certificate.issuer": ", issued by {issuer}",
  "certificate.serial": ", serial {serial}",
  "certificate.validTo": ", valid to {date}",
  "certificate.signingCertificate":
    "Signing certificate: {subject}{issuer}{serial}{validTo}",
  "certificate.timestamp":
    "The signature carries a timestamp from a time-stamping service",
  "certificate.anotherSite": "another site",
  "certificate.apiKey": ' through the API key "{key}"',
  "certificate.embedded":
    "a signing link given to the app at {origin}{key} (embedded signing; identifying the signer was left to that app)",
  "certificate.method.typed": "typed",
  "certificate.method.drawn": "drawn",
  "certificate.method.uploaded": "uploaded",
  "certificate.auth.access_code": "access code from the sender",
  "certificate.auth.account":
    "own account, with email address and password to open it",
  "certificate.auth.email_code": "one-time code sent by email",
  "certificate.reauth": "email address and password given again to sign",
  "error.completeRequired": "Complete all required fields before finishing.",
  "error.credentials.identityNotConfirmed":
    "Your account cannot sign this document right now: an administrator has to confirm your identity, and your email address must be confirmed. Ask the sender or an administrator.",
  "error.credentials.locked":
    "This account is locked for signing after {attempts} wrong passwords. Ask an administrator to unlock it.",
  "error.credentials.wrongMany":
    "That email address or password is not right. {count} tries are left before the account is locked for signing.",
  "error.credentials.wrongOne":
    "That email address or password is not right. {count} try is left before the account is locked for signing.",
  "error.disclosureChanged":
    "The disclosure has changed. Reload the page to read the current one.",
  "error.documentChanged":
    "The document changed while you were signing. Open your signing link again.",
  "error.drawnEmpty": "Drawn signature image data is empty.",
  "error.drawnMustBePng": "Drawn signatures must be submitted as PNG images.",
  "error.drawnTooLarge": "Drawn signature image data is too large.",
  "error.dropdownEntry": "Choose one of the listed options in each dropdown.",
  "error.envelopeChangedWhileDeclining":
    "This envelope changed while you were declining. Open your signing link again.",
  "error.fieldOnce": "Each field can only be submitted once.",
  "error.fieldSaveFailed": "Unable to save one or more field values.",
  "error.finalizeFailed": "Unable to finalize this completed envelope.",
  "error.linkInactive": "This signing link is no longer active.",
  "error.needConsent":
    "Agree to use electronic records and signatures before signing.",
  "error.nextSignerActivate":
    "Unable to activate the next signer for this envelope.",
  "error.noCodeNeeded": "No code is needed for this link.",
  "error.noFieldsAssigned": "No signable fields are assigned to this signer.",
  "error.notProviderSigned":
    "This document is not signed through a signing provider.",
  "error.numberEntry": "Enter a number, such as 1250 or 12.5.",
  "error.part11NoAccount":
    "This document was sent for Part 11 signatures but has no account or meaning for you. Ask the sender to send it again.",
  "error.providerRequired":
    "This document is signed with a certificate in your own name. Continue from the signing page.",
  "error.radioTooMany":
    "Choose only one option in each group of radio buttons.",
  "error.sessionEnded": "This signing session has ended.",
  "error.sourceMissing":
    "The source document for this envelope could not be found.",
  "error.codeExpired": "That code has expired. Send a new one.",
  "error.codeWrong": "That code is not right.",
  "error.checkNotNeeded": "This check is not needed.",
  "error.enterCredentials": "Enter your email address and password to sign.",
  "field.canvas.checkbox": "Checkbox",
  "field.canvas.date": "Date",
  "field.canvas.dropdown": "Choose",
  "field.canvas.fallback": "Field",
  "field.canvas.initials": "Initial",
  "field.canvas.name": "Name",
  "field.canvas.number": "Number",
  "field.canvas.radio": "Option",
  "field.canvas.signature": "Sign",
  "field.canvas.text": "Text",
  "field.label.checkbox": "Checkbox",
  "field.label.date": "Date",
  "field.label.dropdown": "Choose one",
  "field.label.fallback": "Field",
  "field.label.initials": "Initial here",
  "field.label.name": "Name",
  "field.label.number": "Enter a number",
  "field.label.radio": "Option",
  "field.label.signature": "Sign here",
  "field.label.text": "Enter text",
  "field.noun.initials": "initials",
  "field.noun.signature": "signature",
  "field.summary.checkbox": "Checkbox",
  "field.summary.date": "Date",
  "field.summary.dropdown": "Dropdown",
  "field.summary.fallback": "Field",
  "field.summary.initials": "Initials",
  "field.summary.name": "Name",
  "field.summary.number": "Number",
  "field.summary.radio": "Choice",
  "field.summary.signature": "Signature",
  "field.summary.text": "Text input",
  "consentDialog.agree": "Agree and continue",
  "consentDialog.checkboxAria":
    "I agree to use electronic records and signatures",
  "consentDialog.description":
    '{sender} sent you "{title}" to sign electronically.',
  "consentDialog.saveError": "Your agreement could not be saved right now.",
  "consentDialog.title": "Before you sign",
  "declineDialog.cancel": "Cancel",
  "declineDialog.declineToSign": "Decline to sign",
  "declineDialog.declining": "Declining...",
  "declineDialog.description":
    "The sender ({sender}) will be notified that you declined. This cannot be undone.",
  "declineDialog.reason": "Reason (optional)",
  "declineDialog.reasonPlaceholder": "I'd like to discuss some terms first...",
  "declineDialog.title": "Decline to sign?",
  "disclosure.contactAt": "{sender} at {contact}",
  "disclosure.consent":
    "I have read the disclosure above, I can open and save PDF files on this device, and I agree to use electronic records and signatures for this document.",
  "disclosure.covers.heading": "This agreement covers",
  "disclosure.covers.text":
    "This document and the notices about it that are sent to you through this site.",
  "disclosure.needs.heading": "What you need",
  "disclosure.needs.text":
    "A current web browser and a device that can open and save PDF files. You will receive the signed document by email, so keep your email address up to date with the sender. Download and keep the signed copy: it is your record.",
  "disclosure.paper.heading": "You can choose paper instead",
  "disclosure.paper.text":
    "You do not have to agree. To sign on paper instead, or to ask for a paper copy of any document after signing, contact {contact}. A paper copy is free unless {sender} tells you otherwise before you ask.",
  "disclosure.using.heading": "Using electronic records and signatures",
  "disclosure.using.text":
    "{sender} asks you to receive this document and sign it electronically instead of on paper. If you agree, your electronic signature has the same effect as a handwritten one, and the documents you receive this way count as delivered to you in writing.",
  "disclosure.withdraw.heading": "Withdrawing your agreement",
  "disclosure.withdraw.text":
    "You can withdraw this agreement at any time before you sign by declining or by telling {contact}. Withdrawing does not undo a signature you already gave.",
  "done.closeTab": "You can close this tab.",
  "download.expired.title": "This download link has expired",
  "download.expired.description":
    "Download links work for a limited time. You can have new ones sent to the email address this document was sent to.",
  "download.renew.error": "New links could not be sent right now.",
  "download.renew.sent": "New links are on their way to {email}.",
  "download.renew.sending": "Sending...",
  "download.renew.button": "Email me new download links",
  "state.embedExpired": "Ask the app you are using for a new signing link.",
  "done.emailComing":
    "You'll receive an email with the signed document once all parties have signed.",
  "done.fallbackTitle": "this document",
  "done.recorded": 'Your signature has been recorded for "{title}".',
  "done.title": "You're all done.",
  "email.code.line": 'Your code to open "{title}" in {product} is:',
  "email.code.subject": 'Your code for "{title}"',
  "email.code.valid":
    "It works for {minutes} minutes. If you did not just open a signing link, ignore this email.",
  "email.completion.attached":
    "The completed document and its certificate are attached. Keep them: they are your copy of the agreement.",
  "email.completion.copyLine": "{sender} asked for you to receive a copy.",
  "email.completion.fromSender":
    '"{title}" from {sender} has been fully signed in {product}.',
  "email.completion.linksHeading":
    "Download links (available for {days} days; an expired link offers to send a new one):",
  "email.completion.linksNote":
    "Download links are available for {days} days. An expired link offers to send a new one.",
  "email.completion.ready":
    "The completed document and its certificate are ready.",
  "email.completion.subject": '"{title}" is fully signed',
  "email.cta": "Review and sign the document",
  "email.deadlineLine": "This request expires on {date}.",
  "email.downloadCertificate": "Download certificate",
  "email.downloadRedactedCertificate": "Download redacted certificate",
  "email.downloadSigned": "Download signed PDF",
  "email.footer.contact": "Contact",
  "email.footer.privacyNotice": "Privacy notice",
  "email.footer.privacyPolicy": "Privacy Policy",
  "email.footer.questions": "Questions? Contact {address}.",
  "email.footer.sentByOrg": "Sent by {organization} using {product}.",
  "email.footer.sentByProduct": "Sent using {product}.",
  "email.footer.terms": "Terms of Service",
  "email.greeting": "Hi {name},",
  "email.invitation.sent": '{sender} sent you "{title}" through {product}.',
  "email.invitation.subject": '{sender} requested your signature on "{title}"',
  "email.newestLink":
    "If you receive a newer invitation or reminder link, use the newest one.",
  "email.noAccount": "You do not need a {product} account to sign.",
  "email.reminder.auto.intro":
    '{sender} is still waiting for your signature on "{title}", sent through {product}.',
  "email.reminder.auto.subject":
    'Reminder: {sender} is waiting for your signature on "{title}"',
  "email.reminder.manual.intro":
    '{sender} sent you a reminder to sign "{title}" through {product}.',
  "email.reminder.manual.subject":
    '{sender} sent you a reminder to sign "{title}"',
  "email.renewal.keep":
    "Download and keep the files: they are your copy of the record.",
  "email.renewal.line":
    'Here are new download links for "{title}" in {product}. They work for {days} days.',
  "email.renewal.subject": 'New download links for "{title}"',
  "email.text.certificateLabel": "Certificate",
  "email.text.redactedCertificateLabel": "Redacted certificate",
  "email.text.signedPdfLabel": "Signed PDF",
  "email.voided.body": '{sender} voided "{title}" in {product}.',
  "email.voided.note":
    "The signing process has been canceled. No further action is needed.",
  "email.voided.subject": '"{title}" was voided by {sender}',
  "finishDialog.advanced":
    "This document asks for an advanced electronic signature, made with a certificate in your own name.",
  "finishDialog.back": "Back",
  "finishDialog.confirmMeaning":
    "I confirm this meaning. My name, the date and time, and this meaning will be printed with my signature.",
  "finishDialog.confirmMeaningAria": "I confirm the meaning of my signature",
  "finishDialog.continueToProvider": "Continue to {provider}",
  "finishDialog.description": 'You are signing "{title}" from {sender}.',
  "finishDialog.emailAddress": "Email address",
  "finishDialog.enterCredentials":
    "Enter your account's email address and password to sign.",
  "finishDialog.finishing": "Finishing...",
  "finishDialog.finishSigning": "Finish signing",
  "finishDialog.meaningOfSignature": "Meaning of your signature",
  "finishDialog.password": "Password",
  "autofirma.compatibleDevice":
    "To sign with AutoFirma, open the same link from your email in Chrome or Edge on a Windows computer with AutoFirma installed.",
  "autofirma.notReady":
    "AutoFirma is unavailable on this installation. Contact the sender or try again later.",
  "mixed.choose": "Choose how to sign",
  "mixed.simple": "Simple electronic signature (without your own certificate)",
  "mixed.certificate": "Digital certificate with AutoFirma",
  "mixed.certificateUnavailable":
    "AutoFirma requires a linked, supported certificate. Ask the sender to verify its public fingerprint before sending a new envelope.",
  "mixed.fnmtCoverageUnavailable":
    "FNMT revocation status could not be checked. Try again later or contact the sender.",
  "mixed.preselectFailed":
    "No certificate was selected. Check that AutoFirma is installed or try again.",
  "mixed.preselectRejected":
    "This certificate could not be verified for the invited signer. Select your valid FNMT Citizen RSA certificate or contact the sender.",
  "mixed.confirmPreselection":
    "AutoFirma will ask you to select your FNMT Citizen certificate before you can sign. Selecting a certificate does not sign the document.",
  "mixed.preselectionCommitment":
    "Once your certificate is accepted, this turn cannot switch to a simple signature.",
  "mixed.certificateLocked":
    "You chose AutoFirma. Retry with your linked certificate or contact the sender. The envelope cannot switch this turn to simple signing.",
  "mixed.chooseAvailable": "Select an available signing method explicitly.",
  "mixed.chooseToContinue": "Choose a signing method",
  "mixed.confirmSimple": "Confirm simple signature",
  "mixed.continueAutoFirma": "Continue with AutoFirma",
  "mixed.confirmCertificate":
    "AutoFirma will ask you to sign using your linked certificate and then return you here. By continuing, you intend this signature to be binding.",
  "mixed.certificateCommitment":
    "Once you continue with AutoFirma, you cannot switch this turn to simple signing.",
  "mixed.accountRequired":
    "Sign in to the authorized account in this browser before signing.",
  "review.mixedRequired": "Mixed signing: first signer must use AutoFirma",
  "review.mixedRequiredOrder":
    "{first} must sign with AutoFirma first. Once that signature is accepted, {second} is invited and chooses how to sign.",
  "review.mixedRequiredSummary":
    "Mixed signing: the first signer must use AutoFirma; the second signer chooses how to sign.",
  "review.mixedOptIn": "Let each signer choose how to sign",
  "review.mixedIdentityOption":
    "Let each signer choose (second signer with verified DNI/NIE)",
  "review.mixedIdentityLabel": "Second signer's verified DNI/NIE",
  "review.mixedIdentityHelp":
    "Enter the 9 characters in uppercase without spaces or dashes. Only the supported FNMT citizen certificate is accepted for AutoFirma. The signed PDF contains the certificate.",
  "review.mixedIdentityAttest":
    "I verified that this official DNI/NIE belongs to the second signer using an independent, reliable source.",
  "review.mixedOrder":
    "{first} signs first. Once that signature is accepted, {second} is invited and chooses how to sign.",
  "review.mixedFingerprint":
    "Second signer’s public certificate fingerprint (SHA-256, optional)",
  "review.mixedFingerprintHelp":
    "Verify the fingerprint independently. Enter 64 lowercase hexadecimal characters without separators. Without it, the second signer can only choose simple signing.",
  "review.mixedSummary":
    "Mixed signing: each signer chooses when it is their turn.",
  "finishDialog.plainConfirm":
    "By clicking Finish, you confirm that your electronic signature is intended to be binding for this document.",
  "finishDialog.preparing": "Preparing...",
  "finishDialog.providerSteps":
    "Next, {provider} asks you to confirm who you are and to approve the signature. When it is done, you come back here. By continuing, you confirm that your signature is intended to be binding for this document.",
  "finishDialog.qualified":
    "This document asks for a qualified electronic signature, made with a certificate in your own name.",
  "finishDialog.title": "Finish signing?",
  "footer.eSignatures": "E-signatures",
  "footer.eSignaturesLong": "What this is for",
  "footer.poweredBy": "Powered by {name}",
  "footer.privacy": "Privacy",
  "footer.privacyLong": "Privacy Policy",
  "footer.privacyNotice": "Privacy notice",
  "footer.terms": "Terms",
  "footer.termsLong": "Terms of Service",
  "live.allComplete": "All required fields complete",
  "live.assignedFields": "Assigned fields",
  "live.canvasClearedMany": "Canvas cleared {count} times",
  "live.canvasClearedOne": "Canvas cleared once",
  "live.checked": "Checked",
  "live.chooseOne": "Choose one",
  "live.currentSigner": "Current signer",
  "live.currentSignerView": "Current signer view",
  "live.defaultDeclineError":
    "We couldn't record your decline right now. Reload the page or request a fresh signing link from the sender.",
  "live.defaultSubmitError":
    "We couldn't finish signing right now. Reload the page or request a fresh signing link from the sender.",
  "live.decline": "Decline",
  "live.declineConfirm.description":
    "Your decline has been recorded. No further action is needed, and this link no longer opens the document.",
  "live.declineConfirm.title": "You declined to sign",
  "live.documentPage": "Document page",
  "live.downloadPdf": "Download PDF",
  "live.enterANumber": "Enter a number",
  "live.enterText": "Enter text",
  "live.fieldOnPage": "{label} \u00b7 Page {page}",
  "live.finish": "Finish",
  "live.fromSender": "From {sender}",
  "live.lockedFieldsNote":
    "Previous signer values stay visible but locked. Only your assigned fields are interactive.",
  "live.lockedValues": "Locked values visible",
  "live.manyRemaining": "{count} required fields remaining",
  "live.noAnswer": "No answer",
  "live.noFieldsBody":
    "Move between pages to review your assigned fields and any completed values from earlier signers.",
  "live.noFieldsTitle": "No signer fields on this page",
  "live.notANumber": "Not a number",
  "live.numberWarning":
    "A number field marked in red does not hold a number. {message}",
  "live.oneRemaining": "{count} required field remaining",
  "live.optional": "Optional",
  "live.pageOf": "Page {page} of {count}",
  "live.previousPage": "Previous page",
  "live.nextPage": "Next page",
  "live.readyToFinish": "Ready to finish",
  "live.tapToSign": "Tap to sign",
  "live.toolbar.manyRemaining": "{count} required remaining",
  "live.unchecked": "Unchecked",
  "meaning.approval.label": "Approval",
  "meaning.approval.statement": "I approve this document.",
  "meaning.authorship.label": "Authorship",
  "meaning.authorship.statement": "I am the author of this document.",
  "meaning.responsibility.label": "Responsibility",
  "meaning.responsibility.statement":
    "I take responsibility for this document.",
  "meaning.review.label": "Review",
  "meaning.review.statement": "I have reviewed this document.",
  "modal.addInitials": "Add your initials",
  "modal.addSignature": "Add your signature",
  "modal.applyInitials": "Apply initials",
  "modal.applySignature": "Apply signature",
  "modal.canvasAria": "Draw signature canvas",
  "modal.cancel": "Cancel",
  "modal.clear": "Clear",
  "modal.completedAlt": "{signer} completed {fieldType}",
  "modal.description":
    "By signing, you agree that this electronic signature is the legal equivalent of your manual signature.",
  "modal.drawnInitials": "Drawn initials",
  "modal.drawnSignature": "Drawn signature",
  "modal.drawPrompt": "Draw with mouse or finger",
  "modal.drawTab": "Draw",
  "modal.initialsPreviewAlt": "Initials preview",
  "modal.rendered": "Rendered in signature style",
  "modal.signaturePreviewAlt": "Signature preview",
  "modal.typeInitials": "Type initials",
  "modal.typeInitialsPlaceholder": "Type your initials",
  "modal.typeSignature": "Type signature",
  "modal.typeSignaturePlaceholder": "Type your signature",
  "modal.typeTab": "Type",
  "pills.complete": "Complete",
  "pills.fixThis": "Fix this",
  "pills.required": "Required",
  "privacy.basis.body":
    "To let you review and sign the document, to deliver copies, and to keep evidence of who signed what and when. The basis is taking steps for or performing a contract you are part of (GDPR Article 6(1)(b)), the organization's legitimate interest in being able to prove the agreement (Article 6(1)(f)), and any legal duty to keep records (Article 6(1)(c)).",
  "privacy.basis.heading": "Why, and on what basis",
  "privacy.collected.emails":
    "Records of the emails sent to you about the document.",
  "privacy.collected.entries":
    "What you enter: your signature or initials (typed or drawn), dates, text and checkboxes, or your reason for declining.",
  "privacy.collected.evidence":
    "Evidence of signing: when you opened, agreed and signed, your IP address, your browser's description of itself, and the checks you passed (such as an emailed code).",
  "privacy.collected.heading": "What is collected",
  "privacy.collected.name": "Your name and email address, given by the sender.",
  "privacy.description":
    "How your information is used when you sign a document here.",
  "privacy.fallbackOrganization": "The organization that runs this site",
  "privacy.intro":
    "{organization} uses this site to send documents for electronic signature. This notice says what is collected about you when you sign, why, and what you can do about it.",
  "privacy.recipients.body":
    "The other parties to the document see your name, email and signature. The services that run this site process it for {organization}: the hosting provider (Vercel), the database provider (such as Neon), file storage (Vercel Blob) and the email provider (Resend). Some are based in the United States; where information leaves the European Economic Area, it is protected by the EU-US Data Privacy Framework or by standard contractual clauses.",
  "privacy.recipients.heading": "Who else handles it",
  "privacy.responsible.body":
    "{organization} is responsible for your information (the \u201ccontroller\u201d).",
  "privacy.responsible.contactLead": "Contact them at",
  "privacy.responsible.contactTail": ".",
  "privacy.responsible.heading": "Who is responsible",
  "privacy.responsible.noContact":
    "Contact them through the person who sent you the document.",
  "privacy.retention.days":
    "Finished documents and their audit trails are deleted {days} days after they are finished.",
  "privacy.retention.drafts":
    "Unsent drafts are deleted after {days} days without changes.",
  "privacy.retention.heading": "How long it is kept",
  "privacy.retention.untilDeleted":
    "Finished documents and their audit trails are kept until the organization deletes them, because they are evidence of an agreement and many must be kept for years by law.",
  "privacy.rights.body":
    "You can ask {organization} for a copy of your information, to correct it, to restrict or object to its use, or to erase it. A signed record may be kept despite a request to erase it while it is needed as evidence or by law (GDPR Article 17(3)). You can also complain to the data protection authority where you live or work.",
  "privacy.rights.heading": "Your rights",
  "privacy.title": "Privacy notice for signers",
  "providerProblem.cancelled":
    "You did not finish signing at {provider}. Nothing was signed, so you can try again.",
  "providerProblem.expired":
    "Your earlier signing session ended before it finished. Nothing was signed, so you can try again.",
  "providerProblem.failed":
    "{provider} could not complete your signature. Nothing was signed. Try again, or ask the sender for help.",
  "providerProblem.name":
    "The certificate you signed with at {provider} is not in the name this document was sent to. Nothing was signed. If the name is wrong, ask the sender to send the document again under the name on your certificate.",
  "state.alreadySigned.description":
    "You already signed or approved this document. No further action is needed.",
  "state.alreadySigned.title": "You've already finished",
  "state.declined.description":
    "A signer declined, or an approver rejected, this document. No further action is needed.",
  "state.declined.title": "This envelope has been declined",
  "state.error.description":
    "We couldn't load this document right now. Reload the page or request a fresh signing link from the sender.",
  "state.error.title": "Something went wrong. Please try again.",
  "state.expired.description": "Request a new signing link from the sender.",
  "state.expired.title": "This link has expired",
  "state.voided.description":
    "The sender cancelled this document. No further action is needed.",
  "state.voided.title": "This envelope has been voided",
  "verify.accessCodeHelper":
    "The sender gave you this code separately, for example by phone.",
  "verify.accessCodeLabel": "Access code",
  "verify.accountHelper":
    "This document is signed with your own account here. Enter the password you sign in with.",
  "verify.accountLabel": "Password",
  "verify.checkError": "The code could not be checked right now.",
  "verify.tooMany":
    "Too many tries. Wait before trying again, or ask the sender for help.",
  "verify.unavailable":
    "This signing link is no longer available. Ask the sender for a new link.",
  "verify.accountError":
    "Your identity could not be confirmed. Check your email and password, or contact the sender.",
  "verify.cooldown":
    "A code was already sent to {email} less than a minute ago, so no new email went out. Use that code, or send a new one when the countdown on the button ends.",
  "verify.resendReady":
    "A code was sent to {email}. If it has not arrived, you can send a new one now.",
  "verify.resendWait": "Send a new code in {seconds}s",
  "verify.codeSent": "A code was sent to {email}.",
  "verify.continue": "Continue",
  "verify.emailAddress": "Email address",
  "verify.emailCodeHelper":
    "We email a 6-digit code to the address this document was sent to.",
  "verify.emailCodeLabel": "Code from your email",
  "verify.emailHelper": "The address this document was sent to ({email}).",
  "verify.emailMeCode": "Email me a code",
  "verify.intro": '{sender} asked for a check before you open "{title}".',
  "verify.sendError": "The code could not be sent right now.",
  "verify.sendNewCode": "Send a new code",
  "verify.step": "Step {step} of {total}.",
  "verify.title": "Confirm it's you",
};

export type SignerMessageKey = keyof typeof en;

export const es: Partial<Record<SignerMessageKey, Message>> = {
  "approval.intro":
    "{sender} le pide que revise «{title}» y lo apruebe o rechace. No tiene que rellenar nada y no se añade nada suyo al documento.",
  "approval.invitation.subject": "{sender} le pide su aprobación de «{title}»",
  "approval.cta": "Revise y apruebe o rechace el documento",
  "approval.ctaText": "Revise y apruebe o rechace el documento aquí:",
  "approval.noAccount": "No necesita una cuenta de {product} para aprobar.",
  "approval.reminder.auto.subject":
    "Recordatorio: {sender} espera su aprobación de «{title}»",
  "approval.reminder.manual.subject":
    "{sender} le recuerda que apruebe «{title}»",
  "approval.reminder.auto.intro":
    "{sender} sigue esperando su aprobación de «{title}», enviado mediante {product}.",
  "approval.reminder.manual.intro":
    "{sender} le recuerda que apruebe «{title}» mediante {product}.",
  "approval.done": "Se ha registrado su aprobación de «{title}».",
  "approval.reject": "Rechazar",
  "approval.approve": "Aprobar",
  "approval.role": "Aprobador",
  "approval.rejected.title": "Ha rechazado este documento",
  "approval.rejected.description":
    "Se ha registrado su rechazo y se ha avisado al remitente. No necesita hacer nada más y este enlace ya no abre el documento.",
  "approval.finish.description": "Está aprobando «{title}» de {sender}.",
  "approval.finish.title": "¿Aprobar este documento?",
  "approval.finish.confirm":
    "Al pulsar Aprobar, confirma que ha revisado este documento y lo aprueba. Su aprobación queda registrada en el historial de auditoría y en el certificado. No se añade su firma al documento.",
  "approval.approving": "Aprobando...",
  "approval.consent.description":
    "{sender} le envió «{title}» para revisarlo y aprobarlo electrónicamente.",
  "approval.consent.title": "Antes de aprobar",
  "approval.reject.description":
    "Se notificará al remitente ({sender}) que lo ha rechazado. Esto finaliza el sobre para todos y no se puede deshacer.",
  "approval.reject.title": "¿Rechazar este documento?",
  "approval.rejecting": "Rechazando...",
  "certificate.signersApprovers": "Firmantes y aprobadores",
  "certificate.approverNote":
    "Los aprobadores revisaron el documento y lo aprobaron o rechazaron. No añadieron ninguna firma ni se estampó ningún dato suyo en el documento.",
  "certificate.approvals": "Aprobaciones",
  "certificate.approvedBy": "Aprobado por {who} el {date}",
  "certificate.rejectedBy": "Rechazado por {who} el {date}{reason}",
  "certificate.approvedAt": "Aprobado el {date}",
  "certificate.rejectedAt": "Rechazado el {date}",
  "certificate.approvalWaiting": "Pendiente de aprobación",
  "certificate.approvalWaitingVoided":
    "Pendiente de aprobación cuando se anuló el sobre",
  "certificate.approvalWaitingDeclined":
    "Pendiente de aprobación cuando se rechazó el sobre",
  "certificate.approvedIp": "Aprobado desde la IP {ip}",
  "live.remaining": {
    one: "{count} campo obligatorio pendiente",
    other: "{count} campos obligatorios pendientes",
  },
  "email.ctaText": "Revise y firme el documento",
  "privacy.lastUpdated": "Última actualización {date}",
  "state.completed.title": "Este sobre se ha completado",
  "state.completed.body":
    "Todos han firmado este documento. No es necesario hacer nada más.",
  "certificate.title": "Certificado de finalización de SignuDoc",
  "certificate.auditTitle": "Certificado de auditoría de SignuDoc",
  "certificate.id": "ID del sobre: {value}",
  "certificate.document": "Título del documento: {value}",
  "certificate.source": "PDF original: {value}",
  "certificate.sourceHash": "Hash del documento original: {value}",
  "certificate.signedHash": "SHA-256 del documento firmado: {value}",
  "certificate.auditHash":
    "Huella del registro de auditoría (SHA-256): {value}",
  "certificate.status": "Estado: {value}",
  "certificate.signers": "Firmantes",
  "certificate.parallel":
    "Se pidió a los firmantes con el mismo número que firmaran al mismo tiempo. Cada número comenzó cuando todos los del número anterior habían firmado.",
  "certificate.cc": "Destinatarios de copia",
  "certificate.ccNote":
    "Recibieron una copia del documento terminado. No lo firmaron.",
  "certificate.events": "Eventos de auditoría",
  "certificate.check": "Cómo verificar este registro",
  "certificate.checkBody":
    "El documento firmado y este certificado están sellados con una firma digital. Un lector de PDF muestra el sello como válido solo si el archivo no ha cambiado desde que se selló. Los valores SHA-256 anteriores también se pueden comprobar en la página de verificación de este sitio.",
  "certificate.completed": "Completado",
  "certificate.declined": "Rechazado",
  "certificate.voided": "Anulado",
  "certificate.sent": "Enviado",
  "certificate.draft": "Borrador",
  "certificate.completedAt": "Completado el",
  "certificate.declinedAt": "Rechazado el",
  "certificate.voidedAt": "Anulado el",
  "certificate.recordedAt": "Registrado el",
  "certificate.signedAt": "Firmado el {date}",
  "certificate.signerDeclinedAt": "Rechazado el {date}",
  "certificate.waitingVoided": "Pendiente de firma cuando se anuló el sobre",
  "certificate.waitingDeclined":
    "Pendiente de firma cuando se rechazó el sobre",
  "certificate.waiting": "Pendiente de firma",
  "certificate.notReached": "No llegó su turno",
  "certificate.language": "Idioma: {language}",
  "certificate.statement": "Declaración de consentimiento: {statement}",
  "certificate.identified": "Identificado mediante: {methods}",
  "certificate.link": "posesión del enlace de firma enviado por correo",
  "certificate.agreed":
    "Aceptó usar registros y firmas electrónicos el {date}{version}",
  "certificate.version": " (declaración {version})",
  "certificate.adopted": "Firma adoptada mediante: {methods}",
  "email.voided.signedNote":
    "El proceso de firma se ha cancelado, por lo que el documento que firmaste no se completará. No tienes que hacer nada más.",
  "certificate.ip": "Firmado desde la IP {ip}",
  "certificate.qualified": "una firma electrónica cualificada",
  "certificate.advanced": "una firma electrónica avanzada",
  "certificate.through": " mediante {provider}",
  "certificate.provider":
    "Firmado con {level}{provider}{method}; la firma está en el PDF firmado",
  "certificate.issuer": ", emitido por {issuer}",
  "certificate.serial": ", número de serie {serial}",
  "certificate.validTo": ", válido hasta {date}",
  "certificate.signingCertificate":
    "Certificado de firma: {subject}{issuer}{serial}{validTo}",
  "certificate.timestamp":
    "La firma incluye un sello de tiempo de un servicio de sellado de tiempo",
  "certificate.anotherSite": "otro sitio",
  "certificate.apiKey": ' mediante la clave API "{key}"',
  "certificate.embedded":
    "un enlace de firma entregado a la aplicación en {origin}{key} (firma integrada; la identificación del firmante se dejó a esa aplicación)",
  "certificate.method.typed": "escrita",
  "certificate.method.drawn": "dibujada",
  "certificate.method.uploaded": "cargada",
  "certificate.auth.access_code": "código de acceso del remitente",
  "certificate.auth.account":
    "cuenta propia, con correo y contraseña para abrirla",
  "certificate.auth.email_code": "código de un solo uso enviado por correo",
  "certificate.reauth": "correo y contraseña introducidos de nuevo para firmar",
  "error.completeRequired":
    "Complete todos los campos obligatorios antes de terminar.",
  "error.credentials.identityNotConfirmed":
    "Su cuenta no puede firmar este documento en este momento: un administrador debe confirmar su identidad y su dirección de correo debe estar confirmada. Pida ayuda al remitente o a un administrador.",
  "error.credentials.locked":
    "Esta cuenta quedó bloqueada para firmar después de {attempts} contraseñas incorrectas. Pida a un administrador que la desbloquee.",
  "error.credentials.wrongMany":
    "Ese correo o esa contraseña no son correctos. Quedan {count} intentos antes de que la cuenta se bloquee para firmar.",
  "error.credentials.wrongOne":
    "Ese correo o esa contraseña no son correctos. Queda {count} intento antes de que la cuenta se bloquee para firmar.",
  "error.disclosureChanged":
    "El aviso ha cambiado. Vuelva a cargar la página para leer el actual.",
  "error.documentChanged":
    "El documento cambió mientras firmaba. Abra de nuevo su enlace de firma.",
  "error.drawnEmpty":
    "Los datos de la imagen de la firma dibujada están vacíos.",
  "error.drawnMustBePng":
    "Las firmas dibujadas deben enviarse como imágenes PNG.",
  "error.drawnTooLarge":
    "Los datos de la imagen de la firma dibujada son demasiado grandes.",
  "error.dropdownEntry":
    "Elija una de las opciones de la lista en cada menú desplegable.",
  "error.envelopeChangedWhileDeclining":
    "Este sobre cambió mientras rechazaba. Abra de nuevo su enlace de firma.",
  "error.fieldOnce": "Cada campo solo puede enviarse una vez.",
  "error.fieldSaveFailed": "No se pudo guardar uno o más valores de campo.",
  "error.finalizeFailed": "No se pudo finalizar este sobre completado.",
  "error.linkInactive": "Este enlace de firma ya no está activo.",
  "error.needConsent":
    "Acepte usar registros y firmas electrónicas antes de firmar.",
  "error.nextSignerActivate":
    "No se pudo activar al siguiente firmante de este sobre.",
  "error.noCodeNeeded": "Este enlace no necesita código.",
  "error.noFieldsAssigned":
    "No hay campos para firmar asignados a este firmante.",
  "error.notProviderSigned":
    "Este documento no se firma a través de un proveedor de firma.",
  "error.numberEntry": "Escriba un número, por ejemplo 1250 o 12.5.",
  "error.part11NoAccount":
    "Este documento se envió para firmas Part 11 pero no tiene cuenta ni significado para usted. Pida al remitente que lo envíe de nuevo.",
  "error.providerRequired":
    "Este documento se firma con un certificado a su nombre. Continúe desde la página de firma.",
  "error.radioTooMany":
    "Elija solo una opción en cada grupo de botones de opción.",
  "error.sessionEnded": "Esta sesión de firma ha terminado.",
  "error.sourceMissing":
    "No se pudo encontrar el documento original de este sobre.",
  "error.codeExpired": "Ese código ha caducado. Envíe uno nuevo.",
  "error.codeWrong": "Ese código no es correcto.",
  "error.checkNotNeeded": "Esta comprobación no es necesaria.",
  "error.enterCredentials": "Escriba su correo y su contraseña para firmar.",
  "field.canvas.checkbox": "Casilla",
  "field.canvas.date": "Fecha",
  "field.canvas.dropdown": "Elegir",
  "field.canvas.fallback": "Campo",
  "field.canvas.initials": "Inicial",
  "field.canvas.name": "Nombre",
  "field.canvas.number": "Número",
  "field.canvas.radio": "Opción",
  "field.canvas.signature": "Firmar",
  "field.canvas.text": "Texto",
  "field.label.checkbox": "Casilla",
  "field.label.date": "Fecha",
  "field.label.dropdown": "Elija una opción",
  "field.label.fallback": "Campo",
  "field.label.initials": "Ponga sus iniciales aquí",
  "field.label.name": "Nombre",
  "field.label.number": "Escriba un número",
  "field.label.radio": "Opción",
  "field.label.signature": "Firme aquí",
  "field.label.text": "Escriba un texto",
  "field.noun.initials": "iniciales",
  "field.noun.signature": "firma",
  "field.summary.checkbox": "Casilla",
  "field.summary.date": "Fecha",
  "field.summary.dropdown": "Desplegable",
  "field.summary.fallback": "Campo",
  "field.summary.initials": "Iniciales",
  "field.summary.name": "Nombre",
  "field.summary.number": "Número",
  "field.summary.radio": "Elección",
  "field.summary.signature": "Firma",
  "field.summary.text": "Texto",
  "consentDialog.agree": "Aceptar y continuar",
  "consentDialog.checkboxAria": "Acepto usar registros y firmas electrónicas",
  "consentDialog.description":
    "{sender} le envió «{title}» para firmarlo electrónicamente.",
  "consentDialog.saveError":
    "No pudimos guardar su aceptación en este momento.",
  "consentDialog.title": "Antes de firmar",
  "declineDialog.cancel": "Cancelar",
  "declineDialog.declineToSign": "Rechazar la firma",
  "declineDialog.declining": "Rechazando...",
  "declineDialog.description":
    "Se notificará al remitente ({sender}) que ha rechazado el documento. Esto no se puede deshacer.",
  "declineDialog.reason": "Motivo (opcional)",
  "declineDialog.reasonPlaceholder":
    "Me gustaría comentar antes algunas condiciones...",
  "declineDialog.title": "¿Rechazar la firma?",
  "disclosure.contactAt": "{sender} en {contact}",
  "disclosure.consent":
    "He leído el aviso anterior, puedo abrir y guardar archivos PDF en este dispositivo, y acepto usar registros y firmas electrónicas para este documento.",
  "done.closeTab": "Puede cerrar esta pestaña.",
  "download.expired.title": "Este enlace de descarga ha caducado",
  "download.expired.description":
    "Los enlaces de descarga funcionan durante un tiempo limitado. Puede recibir nuevos enlaces en el correo al que se envió este documento.",
  "download.renew.error":
    "No se pudieron enviar nuevos enlaces en este momento.",
  "download.renew.sent": "Los nuevos enlaces están en camino a {email}.",
  "download.renew.sending": "Enviando...",
  "download.renew.button": "Enviarme nuevos enlaces de descarga",
  "state.embedExpired":
    "Pida un nuevo enlace de firma a la aplicación que está usando.",
  "done.emailComing":
    "Recibirá un correo con el documento firmado cuando todas las partes hayan firmado.",
  "done.fallbackTitle": "este documento",
  "done.recorded": "Su firma ha quedado registrada para «{title}».",
  "done.title": "Ya ha terminado.",
  "email.code.line": "Su código para abrir «{title}» en {product} es:",
  "email.code.subject": "Su código para «{title}»",
  "email.code.valid":
    "Funciona durante {minutes} minutos. Si no acaba de abrir un enlace de firma, ignore este correo.",
  "email.completion.attached":
    "El documento completado y su certificado van adjuntos. Consérvelos: son su copia del acuerdo.",
  "email.completion.copyLine": "{sender} pidió que recibiera una copia.",
  "email.completion.fromSender":
    "«{title}», de {sender}, está completamente firmado en {product}.",
  "email.completion.linksHeading":
    "Enlaces de descarga (disponibles durante {days} días; un enlace caducado ofrece enviar uno nuevo):",
  "email.completion.linksNote":
    "Los enlaces de descarga están disponibles durante {days} días. Un enlace caducado ofrece enviar uno nuevo.",
  "email.completion.ready":
    "El documento completado y su certificado están listos.",
  "email.completion.subject": "«{title}» está completamente firmado",
  "email.cta": "Revise y firme el documento",
  "email.deadlineLine": "Esta solicitud vence el {date}.",
  "email.downloadCertificate": "Descargar el certificado",
  "email.downloadRedactedCertificate": "Descargar el certificado redactado",
  "email.downloadSigned": "Descargar el PDF firmado",
  "email.footer.contact": "Contacto",
  "email.footer.privacyNotice": "Aviso de privacidad",
  "email.footer.privacyPolicy": "Política de privacidad",
  "email.footer.questions": "¿Preguntas? Escriba a {address}.",
  "email.footer.sentByOrg": "Enviado por {organization} con {product}.",
  "email.footer.sentByProduct": "Enviado con {product}.",
  "email.footer.terms": "Términos del servicio",
  "email.greeting": "Hola {name}:",
  "email.invitation.sent": "{sender} le envió «{title}» a través de {product}.",
  "email.invitation.subject": "{sender} le pide su firma en «{title}»",
  "email.newestLink":
    "Si recibe un enlace de invitación o recordatorio más nuevo, use el más nuevo.",
  "email.noAccount": "No necesita una cuenta de {product} para firmar.",
  "email.reminder.auto.intro":
    "{sender} sigue esperando su firma en «{title}», enviado a través de {product}.",
  "email.reminder.auto.subject":
    "Recordatorio: {sender} espera su firma en «{title}»",
  "email.reminder.manual.intro":
    "{sender} le envió un recordatorio para firmar «{title}» a través de {product}.",
  "email.reminder.manual.subject":
    "{sender} le envió un recordatorio para firmar «{title}»",
  "email.renewal.keep":
    "Descargue y conserve los archivos: son su copia del registro.",
  "email.renewal.line":
    "Aquí tiene nuevos enlaces de descarga para «{title}» en {product}. Funcionan durante {days} días.",
  "email.renewal.subject": "Nuevos enlaces de descarga para «{title}»",
  "email.text.certificateLabel": "Certificado",
  "email.text.redactedCertificateLabel": "Certificado redactado",
  "email.text.signedPdfLabel": "PDF firmado",
  "email.voided.body": "{sender} anuló «{title}» en {product}.",
  "email.voided.note":
    "El proceso de firma fue cancelado. No necesita hacer nada más.",
  "email.voided.subject": "«{title}» fue anulado por {sender}",
  "finishDialog.advanced":
    "Este documento pide una firma electrónica avanzada, hecha con un certificado a su nombre.",
  "finishDialog.back": "Volver",
  "finishDialog.confirmMeaning":
    "Confirmo este significado. Mi nombre, la fecha y la hora, y este significado se imprimirán junto a mi firma.",
  "finishDialog.confirmMeaningAria": "Confirmo el significado de mi firma",
  "finishDialog.continueToProvider": "Continuar con {provider}",
  "finishDialog.description": "Está firmando «{title}» de {sender}.",
  "finishDialog.emailAddress": "Correo electrónico",
  "finishDialog.enterCredentials":
    "Escriba el correo y la contraseña de su cuenta para firmar.",
  "finishDialog.finishing": "Terminando...",
  "finishDialog.finishSigning": "Terminar de firmar",
  "finishDialog.meaningOfSignature": "Significado de su firma",
  "finishDialog.password": "Contraseña",
  "finishDialog.plainConfirm":
    "Al pulsar Terminar, confirma que su firma electrónica tiene la intención de ser vinculante para este documento.",
  "finishDialog.preparing": "Preparando...",
  "finishDialog.providerSteps":
    "A continuación, {provider} le pedirá confirmar quién es y aprobar la firma. Cuando termine, volverá aquí. Al continuar, confirma que su firma tiene la intención de ser vinculante para este documento.",
  "finishDialog.qualified":
    "Este documento pide una firma electrónica cualificada, hecha con un certificado a su nombre.",
  "finishDialog.title": "¿Terminar de firmar?",
  "autofirma.compatibleDevice":
    "Para firmar con AutoFirma, abre el mismo enlace de tu correo en Chrome o Edge en un ordenador Windows con AutoFirma instalada.",
  "autofirma.notReady":
    "AutoFirma no está disponible en esta instalación. Contacta con el remitente o inténtalo más tarde.",
  "mixed.choose": "Elige cómo quieres firmar",
  "mixed.simple": "Firma electrónica simple (sin certificado propio)",
  "mixed.certificate": "Certificado digital con AutoFirma",
  "mixed.certificateUnavailable":
    "AutoFirma requiere un certificado vinculado y admitido. Pide al remitente que verifique su huella pública antes de enviar un sobre nuevo.",
  "mixed.fnmtCoverageUnavailable":
    "No se pudo comprobar la revocación con FNMT. Reinténtalo más tarde o contacta con el remitente.",
  "mixed.preselectFailed":
    "No se seleccionó ningún certificado. Comprueba que AutoFirma esté instalada o vuelve a intentarlo.",
  "mixed.preselectRejected":
    "No se pudo verificar este certificado para el firmante invitado. Selecciona tu certificado FNMT Ciudadano RSA vigente o contacta con el remitente.",
  "mixed.confirmPreselection":
    "AutoFirma te pedirá seleccionar tu certificado FNMT Ciudadano antes de firmar. Seleccionar el certificado no firma el documento.",
  "mixed.preselectionCommitment":
    "Una vez validado el certificado, no podrás cambiar este turno a firma simple.",
  "mixed.certificateLocked":
    "Has elegido AutoFirma. Reintenta con tu certificado vinculado o contacta con el remitente. No puedes cambiar este turno a firma simple.",
  "mixed.chooseAvailable":
    "Selecciona expresamente un método de firma disponible.",
  "mixed.chooseToContinue": "Elige un método de firma",
  "mixed.confirmSimple": "Confirmar firma simple",
  "mixed.continueAutoFirma": "Continuar con AutoFirma",
  "mixed.confirmCertificate":
    "AutoFirma te pedirá firmar con tu certificado vinculado y después volverás aquí. Al continuar, confirmas que tu firma tiene intención de ser vinculante.",
  "mixed.certificateCommitment":
    "Una vez que continúes con AutoFirma, no podrás cambiar este turno a firma simple.",
  "mixed.accountRequired":
    "Inicia sesión con la cuenta autorizada en este navegador antes de firmar.",
  "review.mixedRequired":
    "Firma mixta: AutoFirma obligatoria para el primer firmante",
  "review.mixedRequiredOrder":
    "{first} debe firmar primero con AutoFirma. Solo cuando se acepte su firma, se invitará a {second} para que elija cómo firmar.",
  "review.mixedRequiredSummary":
    "Firma mixta: AutoFirma es obligatoria para el primer firmante; el segundo elige cómo firmar.",
  "review.mixedOptIn": "Dejar que cada firmante elija cómo firmar",
  "review.mixedIdentityOption":
    "Dejar elegir a cada firmante (segundo con DNI/NIE verificado)",
  "review.mixedIdentityLabel": "DNI/NIE verificado del segundo firmante",
  "review.mixedIdentityHelp":
    "Introduce los 9 caracteres en mayúsculas, sin espacios ni guiones. AutoFirma solo admite el certificado FNMT de ciudadano compatible. El PDF firmado contiene el certificado.",
  "review.mixedIdentityAttest":
    "He comprobado con una fuente fiable e independiente que este DNI/NIE oficial pertenece al segundo firmante.",
  "review.mixedOrder":
    "{first} firma primero. Solo cuando se acepte su firma, se invitará a {second} para que elija cómo firmar.",
  "review.mixedFingerprint":
    "Huella pública del certificado del segundo firmante (SHA-256, opcional)",
  "review.mixedFingerprintHelp":
    "Verifica la huella por un canal independiente. Introduce 64 caracteres hexadecimales en minúsculas, sin separadores. Sin ella, el segundo firmante solo puede elegir firma simple.",
  "review.mixedSummary":
    "Firma mixta: cada firmante elige cómo firmar cuando llega su turno.",
  "footer.eSignatures": "Firmas electrónicas",
  "footer.eSignaturesLong": "Para qué sirve",
  "footer.poweredBy": "Con la tecnología de {name}",
  "footer.privacy": "Privacidad",
  "footer.privacyLong": "Política de privacidad",
  "footer.privacyNotice": "Aviso de privacidad",
  "footer.terms": "Términos",
  "footer.termsLong": "Términos del servicio",
  "live.allComplete": "Todos los campos obligatorios están completos",
  "live.assignedFields": "Campos asignados",
  "live.canvasClearedMany": "Lienzo borrado {count} veces",
  "live.canvasClearedOne": "Lienzo borrado una vez",
  "live.checked": "Marcada",
  "live.chooseOne": "Elija una opción",
  "live.currentSigner": "Firmante actual",
  "live.currentSignerView": "Vista del firmante actual",
  "live.defaultDeclineError":
    "No pudimos registrar su rechazo en este momento. Vuelva a cargar la página o pida al remitente un nuevo enlace de firma.",
  "live.defaultSubmitError":
    "No pudimos completar la firma en este momento. Vuelva a cargar la página o pida al remitente un nuevo enlace de firma.",
  "live.decline": "Rechazar",
  "live.declineConfirm.description":
    "Su rechazo ha quedado registrado. No necesita hacer nada más, y este enlace ya no abre el documento.",
  "live.declineConfirm.title": "Ha rechazado firmar",
  "live.documentPage": "Página del documento",
  "live.downloadPdf": "Descargar PDF",
  "live.enterANumber": "Escriba un número",
  "live.enterText": "Escriba un texto",
  "live.fieldOnPage": "{label} · Página {page}",
  "live.finish": "Terminar",
  "live.fromSender": "De {sender}",
  "live.lockedFieldsNote":
    "Los valores de los firmantes anteriores permanecen visibles pero bloqueados. Solo sus campos asignados son editables.",
  "live.lockedValues": "Valores bloqueados visibles",
  "live.manyRemaining": "{count} campos obligatorios pendientes",
  "live.noAnswer": "Sin respuesta",
  "live.noFieldsBody":
    "Pase por las páginas para revisar sus campos asignados y los valores completados por firmantes anteriores.",
  "live.noFieldsTitle": "No hay campos de firmante en esta página",
  "live.notANumber": "No es un número",
  "live.numberWarning":
    "Un campo de número marcado en rojo no contiene un número. {message}",
  "live.oneRemaining": "{count} campo obligatorio pendiente",
  "live.optional": "Opcional",
  "live.pageOf": "Página {page} de {count}",
  "live.previousPage": "Página anterior",
  "live.nextPage": "Página siguiente",
  "live.readyToFinish": "Listo para terminar",
  "live.tapToSign": "Toque para firmar",
  "live.toolbar.manyRemaining": "{count} pendientes",
  "live.unchecked": "Sin marcar",
  "meaning.approval.label": "Aprobación",
  "meaning.approval.statement": "Apruebo este documento.",
  "meaning.authorship.label": "Autoría",
  "meaning.authorship.statement": "Soy el autor de este documento.",
  "meaning.responsibility.label": "Responsabilidad",
  "meaning.responsibility.statement":
    "Asumo la responsabilidad de este documento.",
  "meaning.review.label": "Revisión",
  "meaning.review.statement": "He revisado este documento.",
  "modal.addInitials": "Añada sus iniciales",
  "modal.addSignature": "Añada su firma",
  "modal.applyInitials": "Aplicar iniciales",
  "modal.applySignature": "Aplicar firma",
  "modal.canvasAria": "Lienzo para dibujar la firma",
  "modal.cancel": "Cancelar",
  "modal.clear": "Borrar",
  "modal.completedAlt": "{signer} completó {fieldType}",
  "modal.description":
    "Al firmar, acepta que esta firma electrónica es el equivalente legal de su firma manuscrita.",
  "modal.drawnInitials": "Iniciales dibujadas",
  "modal.drawnSignature": "Firma dibujada",
  "modal.drawPrompt": "Dibuje con el ratón o con el dedo",
  "modal.drawTab": "Dibujar",
  "modal.initialsPreviewAlt": "Vista previa de las iniciales",
  "modal.rendered": "Con estilo de firma",
  "modal.signaturePreviewAlt": "Vista previa de la firma",
  "modal.typeInitials": "Escribir iniciales",
  "modal.typeInitialsPlaceholder": "Escriba sus iniciales",
  "modal.typeSignature": "Escribir firma",
  "modal.typeSignaturePlaceholder": "Escriba su firma",
  "modal.typeTab": "Escribir",
  "pills.complete": "Completo",
  "pills.fixThis": "Corrija esto",
  "pills.required": "Obligatorio",
  "privacy.basis.body":
    "Para permitirle revisar y firmar el documento, entregar copias y conservar evidencia de quién firmó qué y cuándo. La base legal es la ejecución de un contrato del que usted forma parte (artículo 6(1)(b) del RGPD), el interés legítimo de la organización en poder demostrar el acuerdo (artículo 6(1)(f)) y cualquier obligación legal de conservar registros (artículo 6(1)(c)).",
  "privacy.basis.heading": "Con qué fin y sobre qué base",
  "privacy.collected.emails":
    "Registros de los correos que se le enviaron sobre el documento.",
  "privacy.collected.entries":
    "Lo que usted introduce: su firma o iniciales (escritas o dibujadas), fechas, textos y casillas, o su motivo para rechazar.",
  "privacy.collected.evidence":
    "Evidencia de la firma: cuándo abrió, aceptó y firmó, su dirección IP, la descripción que da su navegador de sí mismo y las comprobaciones que superó (como un código enviado por correo).",
  "privacy.collected.heading": "Qué se recopila",
  "privacy.collected.name":
    "Su nombre y dirección de correo, indicados por el remitente.",
  "privacy.description":
    "Cómo se usa su información cuando firma un documento aquí.",
  "privacy.fallbackOrganization": "La organización que administra este sitio",
  "privacy.intro":
    "{organization} usa este sitio para enviar documentos para firma electrónica. Este aviso indica qué se recopila sobre usted cuando firma, con qué fin y qué puede hacer al respecto.",
  "privacy.recipients.body":
    "Las demás partes del documento ven su nombre, correo y firma. Los servicios que operan este sitio los tratan para {organization}: el proveedor de alojamiento (Vercel), el proveedor de base de datos (por ejemplo Neon), el almacenamiento de archivos (Vercel Blob) y el proveedor de correo (Resend). Algunos están en Estados Unidos; cuando la información sale del Espacio Económico Europeo, queda protegida por el Marco de Privacidad de Datos UE-EE. UU. o por cláusulas contractuales tipo.",
  "privacy.recipients.heading": "Quién más la trata",
  "privacy.responsible.body":
    "{organization} es responsable de su información (el «responsable del tratamiento»).",
  "privacy.responsible.contactLead": "Puede contactarlos en",
  "privacy.responsible.contactTail": ".",
  "privacy.responsible.heading": "Quién es responsable",
  "privacy.responsible.noContact":
    "Póngase en contacto a través de la persona que le envió el documento.",
  "privacy.retention.days":
    "Los documentos terminados y sus registros de auditoría se eliminan {days} días después de terminar.",
  "privacy.retention.drafts":
    "Los borradores no enviados se eliminan tras {days} días sin cambios.",
  "privacy.retention.heading": "Cuánto tiempo se conserva",
  "privacy.retention.untilDeleted":
    "Los documentos terminados y sus registros de auditoría se conservan hasta que la organización los elimine, porque son evidencia de un acuerdo y muchos deben conservarse durante años por ley.",
  "privacy.rights.body":
    "Puede pedir a {organization} una copia de su información, corregirla, limitar u oponerse a su uso, o solicitar su eliminación. Un registro firmado puede conservarse pese a una solicitud de eliminación mientras sea necesario como evidencia o por ley (artículo 17(3) del RGPD). También puede reclamar ante la autoridad de protección de datos del lugar donde vive o trabaja.",
  "privacy.rights.heading": "Sus derechos",
  "privacy.title": "Aviso de privacidad para firmantes",
  "providerProblem.cancelled":
    "No terminó de firmar en {provider}. No se firmó nada, así que puede intentarlo de nuevo.",
  "providerProblem.expired":
    "Su sesión de firma anterior terminó antes de completarse. No se firmó nada, así que puede intentarlo de nuevo.",
  "providerProblem.failed":
    "{provider} no pudo completar su firma. No se firmó nada. Inténtelo de nuevo o pida ayuda al remitente.",
  "providerProblem.name":
    "El certificado con el que firmó en {provider} no está a nombre de la persona a la que se envió este documento. No se firmó nada. Si el nombre no es correcto, pida al remitente que envíe el documento de nuevo con el nombre que figura en su certificado.",
  "state.alreadySigned.description":
    "Ya firmó o aprobó este documento. No necesita hacer nada más.",
  "state.alreadySigned.title": "Ya ha terminado",
  "state.declined.description":
    "Un firmante o un aprobador rechazó este documento. No necesita hacer nada más.",
  "state.declined.title": "Este sobre fue rechazado",
  "state.error.description":
    "No pudimos cargar este documento en este momento. Vuelva a cargar la página o pida al remitente un nuevo enlace de firma.",
  "state.error.title": "Algo salió mal. Inténtelo de nuevo.",
  "state.expired.description": "Pida al remitente un nuevo enlace de firma.",
  "state.expired.title": "Este enlace ha caducado",
  "state.voided.description":
    "El remitente canceló este documento. No necesita hacer nada más.",
  "state.voided.title": "Este sobre fue anulado",
  "verify.accessCodeHelper":
    "El remitente le dio este código por otro medio, por ejemplo por teléfono.",
  "verify.accessCodeLabel": "Código de acceso",
  "verify.accountHelper":
    "Este documento se firma con su propia cuenta aquí. Escriba la contraseña con la que inicia sesión.",
  "verify.accountLabel": "Contraseña",
  "verify.checkError": "No se pudo comprobar el código en este momento.",
  "verify.tooMany":
    "Demasiados intentos. Espere antes de volver a intentarlo o pida ayuda al remitente.",
  "verify.unavailable":
    "Este enlace de firma ya no está disponible. Pida un nuevo enlace al remitente.",
  "verify.accountError":
    "No se pudo confirmar su identidad. Compruebe su correo y contraseña o contacte con el remitente.",
  "verify.cooldown":
    "Ya se envió un código a {email} hace menos de un minuto, por lo que no se envió otro correo. Use ese código o envíe uno nuevo cuando termine la cuenta atrás del botón.",
  "verify.resendReady":
    "Se envió un código a {email}. Si no ha llegado, ya puede enviar uno nuevo.",
  "verify.resendWait": "Enviar un nuevo código en {seconds}s",
  "verify.codeSent": "Se envió un código a {email}.",
  "verify.continue": "Continuar",
  "verify.emailAddress": "Correo electrónico",
  "verify.emailCodeHelper":
    "Enviamos por correo un código de 6 dígitos a la dirección a la que se envió este documento.",
  "verify.emailCodeLabel": "Código de su correo",
  "verify.emailHelper":
    "La dirección a la que se envió este documento ({email}).",
  "verify.emailMeCode": "Enviarme un código por correo",
  "verify.intro":
    "{sender} pidió una comprobación antes de que abra «{title}».",
  "verify.sendError": "No se pudo enviar el código en este momento.",
  "verify.sendNewCode": "Enviar un código nuevo",
  "verify.step": "Paso {step} de {total}.",
  "verify.title": "Confirme que es usted",
};

export type PluralMessage = Partial<Record<Intl.LDMLPluralRule, string>> & {
  other: string;
};
export type Message = string | PluralMessage;
export type Catalogue<K extends string = SignerMessageKey> = Partial<
  Record<K, Message>
>;
export const dictionaries: Record<SignerLocale, Catalogue> = { en, es };
export const LANGUAGE_NAMES: Record<SignerLocale, string> = {
  en: "English",
  es: "Español",
};
export function dateLocale(locale: string): string {
  return locale === "en" ? "en-US" : locale === "es" ? "es-ES" : locale;
}

/** Also used by test-only catalogues: adding a test language never enables it in production. */
export function translate<K extends string>(
  source: Record<K, Message>,
  catalogue: Catalogue<K>,
  locale: string,
  key: K,
  params?: Record<string, string | number>,
): string {
  const message = catalogue[key] ?? source[key];
  const template =
    typeof message === "string"
      ? message
      : (message[
          new Intl.PluralRules(locale).select(Number(params?.count ?? 0))
        ] ?? message.other);
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params && Object.hasOwn(params, name) ? String(params[name]) : placeholder,
  );
}
export function t(
  locale: SignerLocale,
  key: SignerMessageKey,
  params?: Record<string, string | number>,
): string {
  return translate(en, dictionaries[locale] ?? {}, locale, key, params);
}

/** Missing keys are reported separately; malformed translations fail validation. */
export function validateCatalogue(
  source: Record<string, Message>,
  catalogue: Record<string, Message>,
): { errors: string[]; missing: string[] } {
  const errors: string[] = [];
  const placeholders = (text: string) =>
    [...text.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join(",");
  for (const [key, value] of Object.entries(catalogue)) {
    const original = source[key];
    if (original === undefined) {
      errors.push(key + ": unknown key");
      continue;
    }
    const expected = placeholders(
      typeof original === "string" ? original : original.other,
    );
    if (typeof value !== "string" && !value.other?.trim())
      errors.push(key + ": missing other form");
    for (const text of typeof value === "string"
      ? [value]
      : Object.values(value)) {
      if (!text.trim()) errors.push(key + ": empty translation");
      if (placeholders(text) !== expected)
        errors.push(key + ": placeholders differ");
    }
  }
  return {
    errors,
    missing: Object.keys(source).filter((key) => catalogue[key] === undefined),
  };
}
