package com.bowe.meetstudent.mail;

/**
 * Published inside the account transaction. Action links carry a raw one-time token in memory only.
 * {@link #toString()} redacts it and the address.
 *
 * @param lang {@code fr} or {@code en}; anything else is treated as {@code fr}
 */
public record AccountEmailRequested(EmailType type, Integer userId, String to, String firstName, String lang, String token) {

    /** Staff notices carry only the recipient and user ID. */
    public static AccountEmailRequested emailChanged(Integer userId, String previousEmail) {
        return new AccountEmailRequested(EmailType.EMAIL_CHANGED, userId, previousEmail, null, "fr", null);
    }

    @Override
    public String toString() {
        return "AccountEmailRequested[type=" + type + ", userId=" + userId + "]";
    }
}
