package com.bowe.meetstudent.mail;

import org.springframework.web.util.HtmlUtils;

import java.time.Duration;
import java.util.Locale;

/**
 * French and English account emails. Only the first name is interpolated (escaped in HTML); the link is
 * built from the configured front-end origin, the whitelisted language and the token, with the token in
 * the URL fragment so it never reaches a server log or a Referer header.
 */
public final class EmailTemplates {

    private EmailTemplates() {
    }

    private static IllegalArgumentException notAnActionLink() {
        return new IllegalArgumentException("Not an account action link");
    }

    static EmailMessage staffInvitation(StaffInvitationRequested event, MailProperties properties) {
        var ttl = Duration.ofMinutes(properties.getTokens().getResetTtlMinutes());
        var link = stripTrailingSlash(properties.getFrontendBaseUrl()) + "/fr/reset-password#token=" + event.token();
        var subject = "Invitation à rejoindre l’équipe MeetStudent";
        var intro = "Vous avez reçu une invitation à rejoindre l’équipe MeetStudent. "
                + "Choisissez votre mot de passe pour activer votre compte. Ce lien à usage unique est valable "
                + formatTtl(ttl, false) + ". Ensuite, connectez-vous au backoffice MeetStudent "
                + "avec cette adresse e-mail et votre nouveau mot de passe.";
        var footer = "Si vous n’attendiez pas cette invitation, ignorez ce message.";
        var text = intro + "\n\n" + link + "\n\n" + footer;
        var html = "<p>" + intro + "</p><p><a href=\"" + HtmlUtils.htmlEscape(link)
                + "\">Choisir mon mot de passe</a></p><p>" + footer + "</p>";
        return new EmailMessage(EmailType.STAFF_INVITATION, event.userId(), event.to(), subject, text, html);
    }

    public static EmailMessage build(AccountEmailRequested event, String frontendBaseUrl, Duration ttl) {
        if (event.type() == EmailType.EMAIL_CHANGED) {
            // The old mailbox may no longer be trusted. Do not interpolate profile data or build a link.
            var subject = "Votre adresse e-mail MeetStudent a été modifiée";
            var text = "L’adresse e-mail de votre compte MeetStudent a été modifiée. "
                    + "Si vous n’êtes pas à l’origine de ce changement, contactez immédiatement l’équipe MeetStudent.";
            return new EmailMessage(event.type(), event.userId(), event.to(), subject, text, "<p>" + text + "</p>");
        }
        var lang = normalizeLang(event.lang());
        var english = "en".equals(lang);
        var type = switch (event.type()) {
            case STAFF_PASSWORD_RESET -> EmailType.PASSWORD_RESET;
            case STAFF_EMAIL_CHANGE -> EmailType.EMAIL_CHANGE;
            default -> event.type();
        };
        var path = type == EmailType.PASSWORD_RESET ? "reset-password" : "verify-email";
        // The change link opens the same page as the verification one; the marker tells it which endpoint to call.
        var marker = type == EmailType.EMAIL_CHANGE ? "&type=change" : "";
        var link = stripTrailingSlash(frontendBaseUrl) + "/" + lang + "/" + path + "#token=" + event.token() + marker;
        var name = event.firstName() == null ? "" : event.firstName().strip();
        var validity = formatTtl(ttl, english);
        var subject = switch (type) {
            case EMAIL_VERIFICATION -> english ? "Confirm your MeetStudent email address" : "Confirmez votre adresse e-mail MeetStudent";
            case EMAIL_CHANGE -> english ? "Confirm your new MeetStudent email address" : "Confirmez votre nouvelle adresse e-mail MeetStudent";
            case PASSWORD_RESET -> english ? "Reset your MeetStudent password" : "Réinitialisez votre mot de passe MeetStudent";
            default -> throw notAnActionLink();
        };
        var text = (english ? englishText(type) : frenchText(type)).formatted(greeting(name, english, false), validity, link);
        var html = (english ? englishHtml(type) : frenchHtml(type)).formatted(greeting(name, english, true), validity,
                HtmlUtils.htmlEscape(link), HtmlUtils.htmlEscape(link));
        return new EmailMessage(event.type(), event.userId(), event.to(), subject, text, html);
    }

    private static String frenchText(EmailType type) {
        return switch (type) {
            case EMAIL_VERIFICATION -> FR_VERIFY_TEXT;
            case EMAIL_CHANGE -> FR_CHANGE_TEXT;
            case PASSWORD_RESET -> FR_RESET_TEXT;
            default -> throw notAnActionLink();
        };
    }

    private static String englishText(EmailType type) {
        return switch (type) {
            case EMAIL_VERIFICATION -> EN_VERIFY_TEXT;
            case EMAIL_CHANGE -> EN_CHANGE_TEXT;
            case PASSWORD_RESET -> EN_RESET_TEXT;
            default -> throw notAnActionLink();
        };
    }

    private static String frenchHtml(EmailType type) {
        return switch (type) {
            case EMAIL_VERIFICATION -> FR_VERIFY_HTML;
            case EMAIL_CHANGE -> FR_CHANGE_HTML;
            case PASSWORD_RESET -> FR_RESET_HTML;
            default -> throw notAnActionLink();
        };
    }

    private static String englishHtml(EmailType type) {
        return switch (type) {
            case EMAIL_VERIFICATION -> EN_VERIFY_HTML;
            case EMAIL_CHANGE -> EN_CHANGE_HTML;
            case PASSWORD_RESET -> EN_RESET_HTML;
            default -> throw notAnActionLink();
        };
    }

    private static String normalizeLang(String lang) {
        return lang != null && "en".equals(lang.strip().toLowerCase(Locale.ROOT)) ? "en" : "fr";
    }

    private static String stripTrailingSlash(String url) {
        return url.endsWith("/") ? url.substring(0, url.length() - 1) : url;
    }

    private static String greeting(String name, boolean english, boolean html) {
        var hello = english ? "Hello" : "Bonjour";
        if (name.isEmpty()) {
            return hello + ",";
        }
        return hello + " " + (html ? HtmlUtils.htmlEscape(name) : name) + ",";
    }

    private static String formatTtl(Duration ttl, boolean english) {
        long minutes = Math.max(1, ttl.toMinutes());
        if (minutes % 60 == 0) {
            long hours = minutes / 60;
            return english ? hours + (hours == 1 ? " hour" : " hours") : hours + (hours == 1 ? " heure" : " heures");
        }
        return minutes + (english ? (minutes == 1 ? " minute" : " minutes") : (minutes == 1 ? " minute" : " minutes"));
    }

    // Placeholders, in order: greeting, validity, link (plain text) / greeting, validity, href, visible link (HTML).

    private static final String FR_VERIFY_TEXT = """
            %s

            Bienvenue sur MeetStudent. Confirmez votre adresse e-mail en ouvrant ce lien (valable %s) :

            %s

            Si vous n'êtes pas à l'origine de cette inscription, ignorez simplement ce message.

            L'équipe MeetStudent
            """;

    private static final String EN_VERIFY_TEXT = """
            %s

            Welcome to MeetStudent. Confirm your email address by opening this link (valid for %s):

            %s

            If you did not create this account, you can safely ignore this message.

            The MeetStudent team
            """;

    private static final String FR_RESET_TEXT = """
            %s

            Vous avez demandé à réinitialiser votre mot de passe MeetStudent. Ouvrez ce lien pour en choisir un nouveau (valable %s) :

            %s

            Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe actuel reste inchangé.

            L'équipe MeetStudent
            """;

    private static final String EN_RESET_TEXT = """
            %s

            You asked to reset your MeetStudent password. Open this link to choose a new one (valid for %s):

            %s

            If you did not ask for this, ignore this message: your current password stays unchanged.

            The MeetStudent team
            """;

    private static final String FR_VERIFY_HTML = """
            <!doctype html>
            <html lang="fr"><body style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.5">
            <p>%s</p>
            <p>Bienvenue sur MeetStudent. Confirmez votre adresse e-mail (lien valable %s) :</p>
            <p><a href="%s">Confirmer mon adresse e-mail</a></p>
            <p style="font-size:12px;color:#6b7280">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>%s</p>
            <p>Si vous n'êtes pas à l'origine de cette inscription, ignorez simplement ce message.</p>
            <p>L'équipe MeetStudent</p>
            </body></html>
            """;

    private static final String EN_VERIFY_HTML = """
            <!doctype html>
            <html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.5">
            <p>%s</p>
            <p>Welcome to MeetStudent. Confirm your email address (link valid for %s):</p>
            <p><a href="%s">Confirm my email address</a></p>
            <p style="font-size:12px;color:#6b7280">If the link does not work, copy it into your browser:<br>%s</p>
            <p>If you did not create this account, you can safely ignore this message.</p>
            <p>The MeetStudent team</p>
            </body></html>
            """;

    private static final String FR_RESET_HTML = """
            <!doctype html>
            <html lang="fr"><body style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.5">
            <p>%s</p>
            <p>Vous avez demandé à réinitialiser votre mot de passe MeetStudent (lien valable %s) :</p>
            <p><a href="%s">Choisir un nouveau mot de passe</a></p>
            <p style="font-size:12px;color:#6b7280">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>%s</p>
            <p>Si vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe actuel reste inchangé.</p>
            <p>L'équipe MeetStudent</p>
            </body></html>
            """;

    private static final String EN_RESET_HTML = """
            <!doctype html>
            <html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.5">
            <p>%s</p>
            <p>You asked to reset your MeetStudent password (link valid for %s):</p>
            <p><a href="%s">Choose a new password</a></p>
            <p style="font-size:12px;color:#6b7280">If the link does not work, copy it into your browser:<br>%s</p>
            <p>If you did not ask for this, ignore this message: your current password stays unchanged.</p>
            <p>The MeetStudent team</p>
            </body></html>
            """;

    private static final String FR_CHANGE_TEXT = """
            %s
            Vous avez demandé à utiliser cette adresse e-mail pour votre compte MeetStudent. Confirmez-la en ouvrant ce lien (valable %s) :
            %s
            Tant que vous ne l'avez pas confirmée, votre ancienne adresse reste active. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.
            L'équipe MeetStudent
            """;

    private static final String EN_CHANGE_TEXT = """
            %s
            You asked to use this email address for your MeetStudent account. Confirm it by opening this link (valid for %s):
            %s
            Until you confirm it, your previous address stays active. If you did not ask for this, ignore this message.
            The MeetStudent team
            """;

    private static final String FR_CHANGE_HTML = """
            <!doctype html>
            <html lang="fr"><body style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.5">
            <p>%s</p>
            <p>Vous avez demandé à utiliser cette adresse e-mail pour votre compte MeetStudent (lien valable %s) :</p>
            <p><a href="%s">Confirmer ma nouvelle adresse e-mail</a></p>
            <p style="font-size:12px;color:#6b7280">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br>%s</p>
            <p>Tant que vous ne l'avez pas confirmée, votre ancienne adresse reste active. Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.</p>
            <p>L'équipe MeetStudent</p>
            </body></html>
            """;

    private static final String EN_CHANGE_HTML = """
            <!doctype html>
            <html lang="en"><body style="font-family:Arial,Helvetica,sans-serif;color:#1f2937;line-height:1.5">
            <p>%s</p>
            <p>You asked to use this email address for your MeetStudent account (link valid for %s):</p>
            <p><a href="%s">Confirm my new email address</a></p>
            <p style="font-size:12px;color:#6b7280">If the link does not work, copy it into your browser:<br>%s</p>
            <p>Until you confirm it, your previous address stays active. If you did not ask for this, ignore this message.</p>
            <p>The MeetStudent team</p>
            </body></html>
            """;
}
