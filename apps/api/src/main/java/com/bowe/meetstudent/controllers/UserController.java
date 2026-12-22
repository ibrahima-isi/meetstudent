package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.AdminUpdateUserRoleRequest;
import com.bowe.meetstudent.dto.DeleteAccountRequest;
import com.bowe.meetstudent.dto.ProgramDTO;
import com.bowe.meetstudent.dto.RegisterRequest;
import com.bowe.meetstudent.dto.UpdateProfileRequest;
import com.bowe.meetstudent.dto.UserDTO;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.entities.UserEntity;
import com.bowe.meetstudent.entities.enums.ExpertStatus;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.exceptions.TooManyRequestsException;
import com.bowe.meetstudent.mail.EmailType;
import com.bowe.meetstudent.mail.ExpertEmailRequested;
import com.bowe.meetstudent.mappers.Mapper;
import com.bowe.meetstudent.security.UserPrincipal;
import com.bowe.meetstudent.services.EmailVerificationService;
import com.bowe.meetstudent.services.MediaWriteGate;
import com.bowe.meetstudent.services.RoleService;
import com.bowe.meetstudent.services.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springdoc.core.annotations.ParameterObject;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.Optional;

@Slf4j
@RestController
@RequiredArgsConstructor
@RequestMapping(path = "/api/v1/users")
@Tag(name = "03. Users", description = "Endpoints for managing user accounts (Admins, Students, Experts)")
public class UserController {

    private final UserService userService;
    private final PasswordEncoder encoder;
    private final Mapper<UserEntity, UserDTO> userMapper;
    private final Mapper<Program, ProgramDTO> programMapper;
    private final RoleService roleService;
    private final EmailVerificationService emailVerificationService;
    private final ApplicationEventPublisher events;
    private final MediaWriteGate mediaWriteGate;

    @PostMapping
    @Operation(summary = "Create a new user", description = "Registers a student or teacher account; student is the default.")
    @ApiResponse(responseCode = "201", description = "User created successfully")
    @ApiResponse(responseCode = "400", description = "Invalid input data or email already exists")
    public ResponseEntity<?> saveUser(@RequestBody @Validated RegisterRequest request) {
        if (!userService.isPasswordConfirmed(request.getPassword(), request.getConfirmedPassword())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("confirmedPassword", "Les mots de passe ne correspondent pas"));
        }
        if (!userService.emailNotExists(request.getEmail())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("email", "Cet email est déjà utilisé"));
        }
        UserEntity userEntity = UserEntity.builder()
                .firstname(request.getFirstname())
                .lastname(request.getLastname())
                .email(request.getEmail())
                .password(request.getPassword())
                .birthday(request.getBirthday())
                .qualification(request.getQualification())
                .build();
        UserEntity savedUser = this.userService.registerPublic(userEntity, request.getRole(), encoder);
        // The account exists at this point: whatever goes wrong while preparing the mail must not fail it.
        try {
            emailVerificationService.sendVerification(savedUser, request.getLang());
        } catch (TooManyRequestsException ex) {
            log.info("Verification email not queued after registration (rate limit) userId={}", savedUser.getId());
        } catch (Exception ex) {
            // Exception last so the stack trace is kept; messages here never carry a token or a link.
            log.warn("Verification email not queued after registration userId={}", savedUser.getId(), ex);
        }
        if (savedUser.getExpertStatus() == ExpertStatus.PENDING) {
            try {
                events.publishEvent(new ExpertEmailRequested(EmailType.EXPERT_REQUEST_RECEIVED, savedUser.getId(),
                        savedUser.getEmail(), savedUser.getFirstname(), request.getLang(), null));
            } catch (Exception ex) {
                log.warn("Expert request email not queued userId={} cause={}", savedUser.getId(), ex.getClass().getSimpleName());
            }
        }
        UserDTO savedUserDto = this.userMapper.toDTO(savedUser);
        return new ResponseEntity<>(savedUserDto, HttpStatus.CREATED);
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMIN')")
    @Operation(summary = "Get all users (paginated, admin only)", description = "Retrieves a paginated list of all users registered on the platform. Restricted to administrators.")
    @ApiResponse(responseCode = "200", description = "List of users retrieved")
    @ApiResponse(responseCode = "403", description = "Caller is not an administrator")
    public Page<UserDTO> findAll(@ParameterObject Pageable pageable) {
        Page<UserEntity> userEntities = this.userService.findAll(pageable);
        return userEntities.map(userMapper::toDTO);
    }

    @GetMapping(path = "/id/{id}")
    @Operation(summary = "Get a user by ID", description = "Retrieves detailed information about a specific user by their unique ID.")
    @ApiResponse(responseCode = "200", description = "User found")
    @ApiResponse(responseCode = "404", description = "User not found")
    public ResponseEntity<UserDTO> findById(
            @AuthenticationPrincipal UserPrincipal principal,
            @Parameter(description = "ID of the user to retrieve") @PathVariable int id) {
        
        checkOwnershipOrAdmin(principal, id);
        
        Optional<UserEntity> user = this.userService.getUserById(id);
        return user.map( foundUser ->{
            UserDTO dto = this.userMapper.toDTO(foundUser);
            return new ResponseEntity<>(dto, HttpStatus.OK);
        }).orElseThrow(() -> new ResourceNotFoundException("User not found"));
    }

    @GetMapping(path = "/email")
    @Operation(summary = "Get a user by email, including addresses with a literal percent sign")
    @ApiResponse(responseCode = "400", description = "Missing email address")
    @ApiResponse(responseCode = "200", description = "Owner or administrator reads the profile")
    @ApiResponse(responseCode = "403", description = "Non-admin requested another address, registered or not")
    @ApiResponse(responseCode = "404", description = "Unknown address (administrators only)")
    public ResponseEntity<UserDTO> findByEmailQuery(
            @AuthenticationPrincipal UserPrincipal principal,
            @Parameter(required = true) @RequestParam(defaultValue = "") String email) {
        if (email.isBlank()) {
            throw new FieldValidationException("email", "Email is required");
        }
        return findByEmail(principal, email);
    }

    @GetMapping(path = "/email/{email}")
    @Operation(summary = "Get a user by email", description = "Retrieves user details using their unique email address.")
    @ApiResponse(responseCode = "200", description = "Owner or administrator reads the profile")
    @ApiResponse(responseCode = "403", description = "Non-admin requested another address, registered or not")
    @ApiResponse(responseCode = "404", description = "Unknown address (administrators only)")
    public ResponseEntity<UserDTO> findByEmail(
            @AuthenticationPrincipal UserPrincipal principal,
            @Parameter(description = "Email of the user to retrieve") @PathVariable String email) {

        // Only admins can look up arbitrary addresses. For everyone else, read only their own row.
        var user = isAdmin(principal) && principal.isFullStaffAccess()
                ? userService.getUserByEmail(email).orElseThrow(() -> new ResourceNotFoundException("User not found"))
                : userService.getUserById(principal.getId())
                        .filter(owner -> email.equalsIgnoreCase(owner.getEmail()))
                        .orElseThrow(() -> new AccessDeniedException("You can only access or modify your own profile."));
        var dto = userMapper.toDTO(user);
        if (principal.getId().equals(user.getId()) && isAdmin(principal) && "ADMIN".equals(user.getRole().getName())) {
            // Return the canonical back-office role without mutating the managed legacy row.
            dto.setRole(Role.builder().id(user.getRole().getId()).name("ROLE_ADMIN")
                    .description(user.getRole().getDescription()).build());
        }
        if (isAdmin(principal) && !principal.isFullStaffAccess()) {
            dto.setGrantedActions(principal.getStaffPermissions());
        }
        return ResponseEntity.ok(dto);
    }

    @GetMapping(path = "/role/{role}")
    @PreAuthorize("hasRole('ADMIN')")
    @Operation(summary = "Get users by role name (admin only)", description = "Retrieves a list of all users assigned to a specific role (e.g., STUDENT). Restricted to administrators.")
    @ApiResponse(responseCode = "403", description = "Caller is not an administrator")
    @ApiResponse(responseCode = "400", description = "Unknown role")
    public ResponseEntity<List<UserDTO>> findByRole(
            @Parameter(description = "Role name, case-insensitive (STUDENT or ROLE_STUDENT)") @PathVariable String role) {
        Role requestedRole = roleService.findRoleByName(role)
                .orElseThrow(() -> new FieldValidationException("role", "Unknown role"));
        List<UserDTO> userDTOS = this.userService
                .getUsersByRole(requestedRole)
                .stream()
                .map(userMapper::toDTO)
                .toList();
        return new ResponseEntity<>(userDTOS, HttpStatus.OK);
    }

    @PutMapping(path = "/{id}")
    @Operation(summary = "Update a user by ID", description = "Performs a full update of an existing user's profile. Role changes go through PATCH /{id}/role.")
    public ResponseEntity<UserDTO> updateUser(
            @AuthenticationPrincipal UserPrincipal principal,
            @Parameter(description = "ID of the user to update") @PathVariable int id,
            @RequestBody @Validated UpdateProfileRequest request) {

        checkOwnershipOrAdmin(principal, id);

        UserEntity saved = this.userService.patch(id, toProfileUpdates(request), encoder, request.getCurrentPassword(),
                isAdmin(principal) && !principal.getId().equals(id));
        return ResponseEntity.ok(userMapper.toDTO(saved));
    }

    @PatchMapping(path = "{id}")
    @Operation(summary = "Partially update a user by ID", description = "Updates only the specific profile fields provided. Role changes go through PATCH /{id}/role.")
    public ResponseEntity<UserDTO> patchUser(
            @AuthenticationPrincipal UserPrincipal principal,
            @Parameter(description = "ID of the user to patch") @PathVariable int id,
            @RequestBody @Validated UpdateProfileRequest request) {

        checkOwnershipOrAdmin(principal, id);

        UserEntity saved = this.userService.patch(id, toProfileUpdates(request), encoder, request.getCurrentPassword(),
                isAdmin(principal) && !principal.getId().equals(id));
        return ResponseEntity.ok(userMapper.toDTO(saved));
    }

    @PatchMapping(path = "{id}/role")
    @PreAuthorize("hasRole('ADMIN')")
    @Operation(summary = "Change a user's role (admin only)", description = "Assigns a new role to the user. Restricted to administrators. Making someone an Expert approves the account at once (a rejected expert who is moved to another role and back becomes APPROVED); leaving the Expert role clears the approval status; setting the Expert role again on an expert leaves the decision unchanged.")
    @ApiResponse(responseCode = "200", description = "Role updated")
    @ApiResponse(responseCode = "400", description = "Unknown role")
    @ApiResponse(responseCode = "403", description = "Caller is not an administrator")
    public ResponseEntity<UserDTO> patchUserRole(
            @Parameter(description = "ID of the user") @PathVariable int id,
            @RequestBody @Validated AdminUpdateUserRoleRequest request) {

        Role role = roleService.findRoleById(request.getRoleId())
                .orElseThrow(() -> new FieldValidationException("roleId", "Unknown role"));
        UserEntity updates = UserEntity.builder().role(role).build();
        UserEntity saved = this.userService.patchAsAdmin(id, updates, encoder);
        return ResponseEntity.ok(userMapper.toDTO(saved));
    }

    @DeleteMapping(path = "{id}")
    @Operation(summary = "Delete a user by ID", description = "Requires the current password for self-deletion, including administrators. Administrators deleting another account are exempt.")
    @ApiResponse(responseCode = "204", description = "Account deleted")
    @ApiResponse(responseCode = "400", description = "Current password incorrect or missing")
    @ApiResponse(responseCode = "404", description = "User not found")
    public ResponseEntity<Void> deleteById(
            @AuthenticationPrincipal UserPrincipal principal,
            @Parameter(description = "ID of the user to delete") @PathVariable int id,
            @RequestBody(required = false) DeleteAccountRequest request) {
        checkOwnershipOrAdmin(principal, id);
        try (var ignored = mediaWriteGate.enterWrite()) {
            userService.deleteUser(id, encoder, request == null ? null : request.currentPassword(),
                    isAdmin(principal) && !principal.getId().equals(id));
            return ResponseEntity.noContent().build();
        }
    }

    @PostMapping("/{userId}/wishlist/{schoolId}")
    @Operation(summary = "Add a school to user wishlist", description = "Adds a specific school to the user's personal wishlist.")
    public ResponseEntity<UserDTO> addToWishlist(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Integer userId, 
            @PathVariable Integer schoolId) {
        
        checkOwnershipOrAdmin(principal, userId);
        UserEntity user = userService.addToWishlist(userId, schoolId);
        return ResponseEntity.ok(userMapper.toDTO(user));
    }

    @DeleteMapping("/{userId}/wishlist/{schoolId}")
    @Operation(summary = "Remove a school from user wishlist", description = "Removes a specific school from the user's wishlist.")
    public ResponseEntity<UserDTO> removeFromWishlist(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Integer userId, 
            @PathVariable Integer schoolId) {
        
        checkOwnershipOrAdmin(principal, userId);
        UserEntity user = userService.removeFromWishlist(userId, schoolId);
        return ResponseEntity.ok(userMapper.toDTO(user));
    }

    @GetMapping("/{userId}/wishlist/programs")
    @Operation(summary = "List the programs in a user wishlist", description = "Returns the programs of the student's personal wishlist. Owner only.")
    public ResponseEntity<List<ProgramDTO>> getProgramWishlist(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Integer userId) {
        checkOwnershipOrAdmin(principal, userId);
        return ResponseEntity.ok(toProgramDTOs(userService.getProgramWishlist(userId)));
    }

    @PostMapping("/{userId}/wishlist/programs/{programId}")
    @Operation(summary = "Add a program to user wishlist", description = "Idempotent. Answers the updated list of programs; 404 when the program does not exist.")
    public ResponseEntity<List<ProgramDTO>> addProgramToWishlist(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Integer userId,
            @PathVariable Integer programId) {
        checkOwnershipOrAdmin(principal, userId);
        return ResponseEntity.ok(toProgramDTOs(userService.addProgramToWishlist(userId, programId)));
    }

    @DeleteMapping("/{userId}/wishlist/programs/{programId}")
    @Operation(summary = "Remove a program from user wishlist", description = "Answers the updated list of programs.")
    public ResponseEntity<List<ProgramDTO>> removeProgramFromWishlist(
            @AuthenticationPrincipal UserPrincipal principal,
            @PathVariable Integer userId,
            @PathVariable Integer programId) {
        checkOwnershipOrAdmin(principal, userId);
        return ResponseEntity.ok(toProgramDTOs(userService.removeProgramFromWishlist(userId, programId)));
    }

    private List<ProgramDTO> toProgramDTOs(List<Program> programs) {
        return programs.stream().map(programMapper::toDTO).toList();
    }

    private void checkOwnershipOrAdmin(UserPrincipal principal, Integer userId) {
        if (!isAdmin(principal) && !principal.getId().equals(userId)) {
            throw new AccessDeniedException("You can only access or modify your own profile.");
        }
    }

    private UserEntity toProfileUpdates(UpdateProfileRequest request) {
        return UserEntity.builder()
                .firstname(request.getFirstname())
                .lastname(request.getLastname())
                .email(request.getEmail())
                .birthday(request.getBirthday())
                .password(request.getPassword())
                .phone(request.getPhone())
                .qualification(request.getQualification())
                .build();
    }

    private boolean isAdmin(UserPrincipal principal) {
        return principal.getAuthorities().stream()
                .anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
    }
}
