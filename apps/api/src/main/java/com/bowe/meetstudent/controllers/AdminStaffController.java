package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.StaffDetailsRequest;
import com.bowe.meetstudent.dto.validation.OnCreate;
import com.bowe.meetstudent.dto.validation.StrictBooleanDeserializer;
import com.bowe.meetstudent.dto.validation.StrictIntegerDeserializer;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.StaffPermission;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.StaffAccess;
import com.bowe.meetstudent.services.StaffManagementService;
import com.fasterxml.jackson.databind.annotation.JsonDeserialize;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.groups.Default;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Set;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/v1/admin/staff")
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "Staff", description = "Staff accounts and delegated permissions")
public class AdminStaffController {
    private final StaffManagementService service;

    public record StatusChange(
            @NotNull @JsonDeserialize(using = StrictBooleanDeserializer.class) Boolean enabled,
            @NotNull @JsonDeserialize(using = StrictIntegerDeserializer.class) Integer revision) {}

    public record Staff(int id, int revision, String firstname, String lastname, String email, boolean fullAccess,
                        Set<StaffPermission> permissions, String status) {
        static Staff of(UserEntity user) {
            var status = user.isStaffDisabled() ? "DISABLED" :
                    user.getStaffInvitation() == null ? "ACTIVE" : user.getStaffInvitation().name();
            var full = StaffAccess.full(user);
            return new Staff(user.getId(), user.getStaffRevision(), user.getFirstname(), user.getLastname(), user.getEmail(), full,
                    full ? Set.of() : StaffAccess.permissions(user), status);
        }
    }

    @GetMapping
    @Operation(summary = "List staff accounts only, including pending invitations and disabled accounts")
    public List<Staff> list(@AuthenticationPrincipal UserPrincipal principal) {
        return service.list(principal).stream().map(Staff::of).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Invite a new staff member to set their password")
    @ApiResponse(responseCode = "201", description = "Staff account with the invitation delivery status")
    @ApiResponse(responseCode = "409", description = "Address already in use")
    public Staff invite(@AuthenticationPrincipal UserPrincipal principal,
                        @RequestBody @Validated({Default.class, OnCreate.class}) StaffDetailsRequest request) {
        int id = service.invite(principal, request);
        return Staff.of(service.afterDelivery(principal, id));
    }

    @PatchMapping("/{id}")
    @Operation(summary = "Set names and permissions of another staff member")
    public Staff edit(@AuthenticationPrincipal UserPrincipal principal, @PathVariable int id,
                      @RequestBody @Valid StaffDetailsRequest request) {
        return Staff.of(service.edit(principal, id, request));
    }

    @PutMapping("/{id}/status")
    @Operation(summary = "Disable or reactivate another staff account")
    public Staff status(@AuthenticationPrincipal UserPrincipal principal, @PathVariable int id,
                        @RequestBody @Valid StatusChange request) {
        return Staff.of(service.setEnabled(principal, id, request.enabled(), request.revision()));
    }

    @PostMapping("/{id}/resend")
    @Operation(summary = "Replace an unaccepted invitation and send a fresh link")
    @ApiResponse(responseCode = "429", description = "Cooldown or daily limit reached")
    public Staff resend(@AuthenticationPrincipal UserPrincipal principal, @PathVariable int id) {
        service.resend(principal, id);
        return Staff.of(service.afterDelivery(principal, id));
    }
}
