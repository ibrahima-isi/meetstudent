package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.enums.MediaCategory;
import com.bowe.meetstudent.entities.enums.MediaVisibility;
import com.bowe.meetstudent.entities.enums.VerificationStatus;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.exceptions.MediaValidationException;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.repositories.MediaRepository;
import com.bowe.meetstudent.security.UserPrincipal;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class MediaService {

    private final MediaStorage storageService;
    private final MediaRepository mediaRepository;
    private final MediaWriteGate mediaWriteGate;

    private static final List<MediaCategory> PERSONAL_DOCUMENT_CATEGORIES = Arrays.stream(MediaCategory.values())
            .filter(MediaCategory::isPersonalDocument)
            .toList();

    private static final Map<String, Set<String>> ALLOWED_MIME_TYPES_BY_EXTENSION = Map.of(
            "jpg", Set.of("image/jpeg"),
            "jpeg", Set.of("image/jpeg"),
            "png", Set.of("image/png"),
            "webp", Set.of("image/webp"),
            "pdf", Set.of("application/pdf"),
            "mp4", Set.of("video/mp4"),
            "webm", Set.of("video/webm"),
            "mov", Set.of("video/quicktime")
    );

    @Value("${file.max-upload-bytes:10485760}")
    private long maxUploadBytes;

    /** Personal documents (diplomas, ...) one non-admin owner may keep; the field default applies without Spring. */
    @Value("${file.max-personal-docs:20}")
    private int maxPersonalDocs = 20;

    /** Cumulative size of those documents, in bytes (100 MB by default). */
    @Value("${file.max-personal-bytes:104857600}")
    private long maxPersonalBytes = 100L * 1024 * 1024;

    private String validateFile(MultipartFile file, MediaCategory category) {
        if (file == null || file.isEmpty()) {
            throw new MediaValidationException(HttpStatus.BAD_REQUEST, "File is required and cannot be empty");
        }
        if (file.getSize() > maxUploadBytes) {
            throw new MediaValidationException(HttpStatus.PAYLOAD_TOO_LARGE, "File exceeds the maximum allowed size");
        }

        String originalFilename = StringUtils.cleanPath(file.getOriginalFilename() == null ? "" : file.getOriginalFilename());
        int extensionIndex = originalFilename.lastIndexOf(".");
        if (extensionIndex < 0 || extensionIndex == originalFilename.length() - 1) {
            throw new MediaValidationException(HttpStatus.BAD_REQUEST, "File extension is required");
        }

        String extension = originalFilename.substring(extensionIndex + 1).toLowerCase();
        Set<String> allowedMimeTypes = ALLOWED_MIME_TYPES_BY_EXTENSION.get(extension);
        if (allowedMimeTypes == null || !category.getAllowedExtensions().contains(extension)) {
            throw new MediaValidationException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "File extension is not allowed");
        }

        String contentType = normalizeContentType(file.getContentType());
        if (!allowedMimeTypes.contains(contentType)) {
            throw new MediaValidationException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "File type does not match an allowed media type");
        }

        return extension;
    }

    private void validateFileContent(String extension, byte[] content) {
        boolean valid = switch (extension) {
            case "jpg", "jpeg" -> startsWith(content, new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF});
            case "png" -> startsWith(content, new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47});
            case "webp" -> content.length >= 12
                    && startsWith(content, "RIFF".getBytes())
                    && content[8] == 'W' && content[9] == 'E' && content[10] == 'B' && content[11] == 'P';
            case "pdf" -> startsWith(content, "%PDF".getBytes());
            case "mp4" -> content.length >= 12
                    && content[4] == 'f' && content[5] == 't' && content[6] == 'y' && content[7] == 'p';
            case "webm" -> startsWith(content, new byte[]{0x1A, 0x45, (byte) 0xDF, (byte) 0xA3});
            case "mov" -> content.length >= 12
                    && content[4] == 'f' && content[5] == 't' && content[6] == 'y' && content[7] == 'p'
                    && content[8] == 'q' && content[9] == 't';
            default -> false;
        };

        if (!valid) {
            throw new MediaValidationException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "File content does not match its declared type");
        }
    }

    private boolean startsWith(byte[] content, byte[] signature) {
        if (content.length < signature.length) return false;
        for (int i = 0; i < signature.length; i++) {
            if (content[i] != signature[i]) return false;
        }
        return true;
    }

    private String normalizeContentType(String contentType) {
        if (contentType == null) return "";
        int parameterIndex = contentType.indexOf(";");
        String normalized = parameterIndex >= 0 ? contentType.substring(0, parameterIndex) : contentType;
        return normalized.trim().toLowerCase();
    }

    @Transactional(rollbackFor = IOException.class)
    public Media upload(MultipartFile file, MediaCategory category,
                        UserPrincipal principal, String idempotencyKey) throws IOException {
        assertCanUpload(principal, category);
        try (var ignored = mediaWriteGate.enterWrite()) {
            Integer ownerId = category.isPersonalDocument() || category == MediaCategory.USER_PHOTO
                    ? principal.getId()
                    : null;

            if (idempotencyKey != null && !idempotencyKey.isBlank() && ownerId != null) {
                Optional<Media> existing = mediaRepository.findByOwnerIdAndIdempotencyKey(ownerId, idempotencyKey);
                if (existing.isPresent()) {
                    return existing.get();
                }
            }

            String extension = validateFile(file, category);
            byte[] content = file.getBytes();
            validateFileContent(extension, content);

            if (category.isPersonalDocument() && !isAdmin(principal)) {
                assertWithinPersonalQuota(ownerId, file.getSize());
            }
            if (category == MediaCategory.USER_PHOTO) {
                // One profile photo per owner: the previous row goes now, its file only after commit.
                deleteRowsNowFilesAfterCommit(mediaRepository.findByOwnerIdAndCategory(ownerId, category));
            }

            String prefix = category.getVisibility() == MediaVisibility.PUBLIC ? "public/" : "private/";
            String storageKey = prefix + UUID.randomUUID() + "." + extension;
            removeFileUnlessCommitted(storageKey);
            storageService.write(storageKey, content, normalizeContentType(file.getContentType()));

            Media media = Media.builder()
                    .storageKey(storageKey)
                    .originalFilename(file.getOriginalFilename())
                    .contentType(file.getContentType())
                    .sizeBytes(file.getSize())
                    .category(category)
                    .visibility(category.getVisibility())
                    .ownerId(ownerId)
                    .verificationStatus(category.isModerated() ? VerificationStatus.PENDING : null)
                    .idempotencyKey(idempotencyKey)
                    .build();

            try {
                return mediaRepository.save(media);
            } catch (RuntimeException e) {
                // The row never made it: do not leave the just-written file behind.
                deleteFilesQuietly(List.of(storageKey));
                throw e;
            }
        }
    }

    /**
     * Refuses with 409 (the request is fine, the owner's current state is not) when this upload would exceed
     * the personal-document count or cumulative size. Runs after the idempotency lookup, so a retry of an
     * upload that already counted is never counted twice.
     */
    private void assertWithinPersonalQuota(Integer ownerId, long incomingBytes) {
        long count = mediaRepository.countByOwnerIdAndCategoryIn(ownerId, PERSONAL_DOCUMENT_CATEGORIES);
        if (count >= maxPersonalDocs) {
            throw new MediaValidationException(HttpStatus.CONFLICT,
                    "Document limit reached: at most " + maxPersonalDocs + " documents are allowed. Delete one to upload another.");
        }
        long bytes = mediaRepository.sumSizeBytesByOwnerIdAndCategoryIn(ownerId, PERSONAL_DOCUMENT_CATEGORIES);
        if (bytes + incomingBytes > maxPersonalBytes) {
            throw new MediaValidationException(HttpStatus.CONFLICT,
                    "Storage limit reached: documents may use at most " + (maxPersonalBytes / (1024 * 1024))
                            + " MB in total. Delete one to upload another.");
        }
    }

    /** If the surrounding transaction does not commit (rollback, failing commit), the new file is an orphan: remove it. */
    private void removeFileUnlessCommitted(String storageKey) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) return;
        var deferredTask = mediaWriteGate.registerDeferredTask();
        try {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    try {
                        if (status != STATUS_COMMITTED) {
                            deleteFilesQuietly(List.of(storageKey));
                        }
                    } finally {
                        deferredTask.complete();
                    }
                }
            });
        } catch (RuntimeException e) {
            deferredTask.complete();
            throw e;
        }
    }

    public void assertCanUpload(UserPrincipal principal, MediaCategory category) {
        if (principal == null) {
            throw new AccessDeniedException("Authentication required.");
        }
        boolean allowed = principal.getAuthorities().stream()
                .anyMatch(a -> category.getAllowedUploadRoles().contains(a.getAuthority()));
        if (!allowed) {
            throw new AccessDeniedException("You are not allowed to upload this media type.");
        }
    }

    /**
     * Resolves a media row the caller may read. Existence is not leaked: an anonymous caller gets
     * 401 for anything that is not public media (private or unknown), and an authenticated
     * non-admin gets 403 for private media they do not own and for unknown ids alike.
     */
    public Media getAccessibleMedia(Integer mediaId, UserPrincipal principal) {
        Optional<Media> found = mediaRepository.findById(mediaId);

        if (found.isPresent()
                && found.get().getVisibility() == MediaVisibility.PUBLIC) {
            return found.get();
        }
        return requireOwnerOrAdmin(found, principal);
    }

    /**
     * Owner-or-admin gate shared by reads of private media and by every write, whatever the
     * visibility. Media without an owner (school, course and program images) is admin-only.
     * Same existence-hiding as {@link #getAccessibleMedia}: anonymous gets 401, a non-admin gets
     * 403 for someone else's media and for an unknown id alike, an admin gets 404 for unknown.
     */
    private Media requireOwnerOrAdmin(Optional<Media> found, UserPrincipal principal) {
        if (principal == null) {
            throw new org.springframework.security.authentication.InsufficientAuthenticationException(
                    "Authentication required.");
        }
        if (found.isEmpty()) {
            if (isAdmin(principal)) {
                throw new ResourceNotFoundException("Media not found");
            }
            throw new AccessDeniedException("You cannot access this document.");
        }
        Media media = found.get();
        boolean owner = principal.getId() != null && principal.getId().equals(media.getOwnerId());
        if (owner || isAdmin(principal)) {
            return media;
        }
        throw new AccessDeniedException("You cannot access this document.");
    }

    private boolean isAdmin(UserPrincipal principal) {
        return principal != null && principal.getAuthorities().stream()
                .anyMatch(a -> "ROLE_ADMIN".equals(a.getAuthority()));
    }

    @Transactional
    public Media setVerification(Integer mediaId, VerificationStatus status, String reason) {
        if (status != VerificationStatus.VERIFIED && status != VerificationStatus.REJECTED) {
            throw new FieldValidationException("status", "Status must be VERIFIED or REJECTED.");
        }
        try (var ignored = mediaWriteGate.enterWrite()) {
            Media media = mediaRepository.findById(mediaId)
                    .orElseThrow(() -> new ResourceNotFoundException("Media not found"));
            if (!media.getCategory().isModerated()) {
                throw new AccessDeniedException("Only documents are eligible for moderation.");
            }
            media.setVerificationStatus(status);
            media.setRejectionReason(status == VerificationStatus.REJECTED ? reason : null);
            return mediaRepository.save(media);
        }
    }

    public Page<Media> findByStatus(VerificationStatus status, Pageable pageable) {
        return mediaRepository.findByVerificationStatus(status, pageable);
    }

    public List<Media> findOwnedBy(Integer ownerId) {
        return mediaRepository.findByOwnerId(ownerId);
    }

    public List<Media> findByOwnerIdAndCategory(Integer ownerId, MediaCategory category) {
        return mediaRepository.findByOwnerIdAndCategory(ownerId, category);
    }

    public void assertCanDelete(Integer mediaId, UserPrincipal principal) {
        if (isAdmin(principal)) {
            return;
        }
        requireOwnerOrAdmin(mediaRepository.findById(mediaId), principal);
    }

    @Transactional
    public void delete(Integer mediaId, UserPrincipal principal) {
        Media preloaded = isAdmin(principal)
                ? null
                : requireOwnerOrAdmin(mediaRepository.findById(mediaId), principal);
        try (var ignored = mediaWriteGate.enterWrite()) {
            Media media = preloaded != null
                    ? preloaded
                    : requireOwnerOrAdmin(mediaRepository.findById(mediaId), principal);
            deleteRowsNowFilesAfterCommit(List.of(media));
        }
    }

    public Optional<Media> findById(Integer mediaId) {
        if (mediaId == null) return Optional.empty();
        return mediaRepository.findById(mediaId);
    }

    /**
     * Server-side delete of a media row without a principal check, for orchestration by
     * ROLE_ADMIN-gated entity endpoints (school/course/program image replace + delete). Same
     * contract as {@link #deleteByIdsAfterCommit}: the row goes now, the stored file only after
     * the surrounding transaction commits, so a rollback never leaves an entity pointing at a
     * missing file. No-op when the id is null or the row is gone.
     */
    @Transactional
    public void deleteById(Integer mediaId) {
        if (mediaId == null) return;
        deleteByIdsAfterCommit(List.of(mediaId));
    }

    /**
     * Deletes the rows now and the stored files only after the transaction commits, so a rollback
     * (or a failing later step) never leaves rows pointing at files that are already gone.
     * File cleanup is best-effort: a failure is logged by media key and never fails the request.
     */
    @Transactional
    public void deleteAllOwnedBy(Integer ownerId) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            deleteRowsNowFilesAfterCommit(mediaRepository.findByOwnerId(ownerId));
        }
    }

    /**
     * Same contract as {@link #deleteAllOwnedBy}, for explicit media ids (school logo/cover, ...):
     * rows now, stored files only after the transaction commits. Null and unknown ids are skipped.
     */
    @Transactional
    public void deleteByIdsAfterCommit(Collection<Integer> ids) {
        try (var ignored = mediaWriteGate.enterWrite()) {
            List<Media> rows = ids.stream()
                    .filter(Objects::nonNull)
                    .distinct()
                    .map(mediaRepository::findById)
                    .flatMap(Optional::stream)
                    .toList();
            deleteRowsNowFilesAfterCommit(rows);
        }
    }

    private void deleteRowsNowFilesAfterCommit(List<Media> rows) {
        if (rows.isEmpty()) return;
        List<String> keys = rows.stream().map(Media::getStorageKey).toList();
        mediaRepository.deleteAll(rows);
        if (keys.isEmpty()) return;
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            var deferredTask = mediaWriteGate.registerDeferredTask();
            try {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void afterCommit() {
                        deleteFilesQuietly(keys);
                    }

                    @Override
                    public void afterCompletion(int status) {
                        deferredTask.complete();
                    }
                });
            } catch (RuntimeException e) {
                deferredTask.complete();
                throw e;
            }
        } else {
            deleteFilesQuietly(keys);
        }
    }

    private void deleteFilesQuietly(List<String> keys) {
        for (String key : keys) {
            try {
                storageService.delete(key);
            } catch (IOException | RuntimeException e) {
                log.warn("Could not delete stored file for media key {}: {}", key, e.toString());
            }
        }
    }

}
