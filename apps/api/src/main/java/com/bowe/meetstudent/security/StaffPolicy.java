package com.bowe.meetstudent.security;

import com.bowe.meetstudent.entities.enums.StaffPermission;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.Set;

import static com.bowe.meetstudent.entities.enums.StaffPermission.*;

/** Restricted staff keep ROLE_ADMIN for the existing Spring gates. This second gate runs before
 * argument binding, using Spring's matched route template, never a prefix of the raw request URI. */
@Component
public class StaffPolicy implements HandlerInterceptor, WebMvcConfigurer {
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(this).addPathPatterns("/api/v1/**");
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || authentication.getAuthorities().stream()
                .noneMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()))) return true;
        if (authentication.getPrincipal() instanceof UserPrincipal principal) {
            if (principal.isFullStaffAccess()) return true;
            String route = String.valueOf(request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE));
            String method = "HEAD".equals(request.getMethod()) ? "GET" : request.getMethod();
            if (route.startsWith("/api/v1/") && allowed(method, route.substring("/api/v1".length()),
                    principal.getStaffPermissions(), request)) return true;
        }
        throw new AccessDeniedException("Staff permission required");
    }

    private boolean allowed(String method, String path, Set<StaffPermission> grants, HttpServletRequest request) {
        String action = method + " " + path;
        return switch (action) {
            // Self-service endpoints independently enforce ownership.
            case "GET /users/email", "GET /admin/profile", "PATCH /admin/profile", "PUT /admin/profile/password",
                 "GET /users/{id}/email-change", "POST /users/{id}/email-change", "DELETE /users/{id}/email-change",
                 "POST /users/{id}/email-change/resend", "POST /auth", "POST /auth/refresh", "POST /auth/logout",
                 "POST /auth/password-reset/request", "POST /auth/password-reset/confirm",
                 "POST /auth/email-change/confirm", "GET /auth/capabilities" -> true;

            case "GET /admin/staff" -> grants.contains(STAFF_VIEW);
            case "POST /admin/staff" -> grants.contains(STAFF_CREATE) && grants.contains(STAFF_GRANT);
            case "PATCH /admin/staff/{id}" -> grants.contains(STAFF_EDIT);
            case "PUT /admin/staff/{id}/status" -> grants.contains(STAFF_DEACTIVATE);
            case "POST /admin/staff/{id}/resend" -> grants.contains(STAFF_RESEND);

            case "GET /admin/messages" -> grants.contains(MESSAGES_VIEW);
            case "DELETE /admin/messages/{id}" -> grants.contains(MESSAGES_DELETE);
            case "POST /admin/messages/{id}/resend" -> grants.contains(MESSAGES_RESEND);
            case "GET /admin/experts" -> grants.contains(EXPERTS_VIEW);
            case "POST /admin/experts/{id}/approve", "POST /admin/experts/{id}/reject" -> grants.contains(EXPERTS_APPROVE);
            case "GET /site-settings" -> grants.contains(SETTINGS_VIEW);
            case "PATCH /site-settings" -> grants.contains(SETTINGS_EDIT);
            case "POST /admin/mail/test" -> grants.contains(SETTINGS_TEST_MAIL);

            case "GET /admin/forum/reports", "GET /media", "GET /media/{id}",
                 "GET /forum/threads", "GET /forum/threads/{id}", "GET /forum/threads/{id}/replies"
                    -> grants.contains(MODERATION_VIEW);
            case "PATCH /media/{id}/verification", "POST /admin/forum/reports/{id}/handle",
                 "POST /admin/forum/reports/{id}/dismiss", "POST /admin/forum/threads/{id}/hide",
                 "POST /admin/forum/threads/{id}/unhide", "POST /admin/forum/threads/{id}/lock",
                 "POST /admin/forum/threads/{id}/unlock", "POST /admin/forum/replies/{id}/hide",
                 "POST /admin/forum/replies/{id}/unhide" -> grants.contains(MODERATION_EDIT);
            case "DELETE /admin/forum/threads/{id}", "DELETE /admin/forum/replies/{id}"
                    -> grants.contains(MODERATION_DELETE);

            case "POST /media" -> {
                var categories = request.getParameterValues("category");
                yield (grants.contains(CATALOGUE_CREATE) || grants.contains(CATALOGUE_EDIT))
                        && categories != null && categories.length == 1
                        && Set.of("SCHOOL_LOGO", "SCHOOL_COVER", "PROGRAM_PHOTO", "COURSE_PHOTO").contains(categories[0]);
            }
            case "POST /schools", "POST /programs", "POST /courses", "POST /tags", "POST /accreditations"
                    -> grants.contains(CATALOGUE_CREATE);
            case "PUT /schools/{id}", "PATCH /schools/{id}", "PUT /programs/{id}", "PATCH /programs/{id}",
                 "PUT /courses/{id}", "PATCH /courses/{id}", "PUT /accreditations/{id}", "PATCH /accreditations/{id}",
                 "POST /programs/{programId}/accreditations/{accreditationId}",
                 "PUT /programs/{programId}/accreditations/{accreditationId}",
                 "DELETE /programs/{programId}/accreditations/{accreditationId}",
                 "POST /courses/{courseId}/accreditations/{accreditationId}",
                 "DELETE /courses/{courseId}/accreditations/{accreditationId}" -> grants.contains(CATALOGUE_EDIT);
            case "DELETE /schools/{id}", "DELETE /programs/{id}", "DELETE /courses/{id}",
                 "DELETE /tags/{id}", "DELETE /accreditations/{id}" -> grants.contains(CATALOGUE_DELETE);
            default -> method.equals("GET") && grants.contains(CATALOGUE_VIEW)
                    && path.matches("/(schools|programs|courses|tags|accreditations|school-rates|program-rates|course-rates)(/.*)?");
        };
    }
}
