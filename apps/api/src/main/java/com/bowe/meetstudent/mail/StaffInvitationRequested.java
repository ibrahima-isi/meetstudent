package com.bowe.meetstudent.mail;

/** The one-time credential exists in memory only and must never enter the logs. */
public record StaffInvitationRequested(Integer userId, String to, String token) {
    @Override
    public String toString() {
        return "StaffInvitationRequested[userId=" + userId + "]";
    }
}
