package com.bowe.meetstudent.mail;

/** Kinds of transactional emails. */
public enum EmailType {
    EMAIL_VERIFICATION,
    PASSWORD_RESET,
    STAFF_INVITATION,
    STAFF_PASSWORD_RESET,
    STAFF_EMAIL_CHANGE,
    EMAIL_CHANGE,
    /** Security notice to the previous address after a staff email change. */
    EMAIL_CHANGED,
    /** Sent to the team, not to a user; built by {@link ContactEmailTemplates}, never by {@link EmailTemplates}. */
    CONTACT_MESSAGE,
    /** The admin SMTP self-test, sent to the admin who asked for it; built by {@link MailTestEmailTemplates}. */
    MAIL_TEST,
    /** Expert approval flow, sent to the teacher; built by {@link ExpertEmailTemplates}, never by {@link EmailTemplates}. */
    EXPERT_REQUEST_RECEIVED,
    EXPERT_APPROVED,
    EXPERT_REJECTED;

    public boolean isPasswordReset() {
        return this == PASSWORD_RESET || this == STAFF_PASSWORD_RESET;
    }
}
