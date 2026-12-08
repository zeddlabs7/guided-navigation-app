# CLAUDE.md — Yadul Project Guide

This file provides context for AI assistants working on the Yadul codebase.

## Project Overview

Yadul (app name: **Yadul**) is a delivery guidance system that helps recipients guide couriers to their exact location using step-by-step photo-based instructions. Recipients create guidance sets with photos, arrows/markers, and written instructions. Couriers receive a link and follow the visual steps to find the exact door/gate/location.

The project is a **pnpm monorepo** with multiple Vue web apps and a React Native mobile app sharing the same Firebase backend.

## Repository Structure

```
apps/
  recipient-app/     # Vue 3 PWA — recipient creates guidance (the original app)
  courier-app/       # Vue 3 web — courier follows guidance via token link
  admin-portal/      # Vue 3 admin dashboard
  landing-page/      # Vue 3 marketing site
  mobile/            # Expo React Native — recipient app for iOS/Android (PRIMARY FOCUS)

packages/
  types/             # Shared TypeScript types, constants, enums (framework-agnostic)
  core/              # Pure validation and utility functions (framework-agnostic)
  services/          # Firebase SDK wrappers for web apps (uses firebase/* JS SDK)
  i18n/              # Vue i18n setup (Vue-specific, not used by mobile)
  ui/                # Shared Vue components (Vue-specific, not used by mobile)

firebase/
  functions/         # Cloud Functions v2 (Node 20, region me-central2)
  firebase.json      # Hosting, Firestore, Storage, Functions config
  firestore.rules    # Security rules
  storage.rules      # Storage rules
```

## Key Conventions

- **Package manager:** pnpm with workspaces (`pnpm-workspace.yaml`)
- **Node version:** 20 (see `.nvmrc`)
- **Internal packages:** scoped as `@guidenav/*` (e.g. `@guidenav/types`)
- **Workspace protocol:** dependencies use `workspace:*`
- **No Lerna/Nx/Turbo:** simple pnpm filters for orchestration
- **Import alias:** Mobile app uses `@/*` → project root

## Firebase Configuration

- Config lives in `firebase/` (not repo root). Deploy commands `cd firebase` first.
- **Region:** `me-central2` for all Cloud Functions
- Four hosting targets: recipient, courier, admin, landing
- Firestore collections: `users`, `guidanceSets`, `guidanceSteps`, `shareLinks`, `feedbackEvents`, `analyticsEvents`, `whatsappOtpCodes`, `supportRequests`
- Auth providers: WhatsApp OTP (mobile), Phone SMS OTP (web), custom tokens for Firebase Auth sessions

### Cloud Functions

| Function | Trigger | Purpose |
|----------|---------|---------|
| `validateToken` | `onRequest` | POST `{ token }` — validate share link, check expiry |
| `loadGuidanceData` | `onRequest` | Token → full guidance set + courier-visible steps |
| `validateShareLink` | `onCall` | Callable variant of token validation |
| `loadGuidanceByToken` | `onCall` | Callable full courier load |
| `revokeShareLink` | `onCall` | Owner deletes share link |
| `sendWhatsAppOTP` | `onCall` | Rate-limited WhatsApp OTP send |
| `verifyWhatsAppOTP` | `onCall` | Verify OTP → custom token |
| `translateTexts` | `onRequest` | Batch Google Translate (ar/hi/ur/bn) |
| `submitFeedback` | `onCall` | Append feedback events |
| `logAnalyticsEvent` | `onCall` | Append analytics events |
| `devSignIn` | `onCall` | Dev-only custom token for fixed UID |
| `onSupportRequestCreated` | `onDocumentCreated` | Email notification on support request |

## Package Boundaries

- `packages/types` and `packages/core` are **pure TypeScript** with zero browser/framework dependencies. Safe for both Vue web apps and React Native.
- `packages/services` depends on the Firebase JS SDK and uses browser APIs (`crypto.subtle`, `new Image()`, `URL.createObjectURL`). It is **not** compatible with React Native.
- `packages/ui` and `packages/i18n` are Vue-specific.
- The mobile app has its own service layer using `@react-native-firebase/*`.

### `@guidenav/types` — Key Domain Types

- **`AddressType`:** `APARTMENT_BUILDING`, `VILLA`, `RESIDENTIAL_COMPOUND`, `OFFICE_BUILDING`, `COMMERCIAL_BUILDING`, `OTHER`
- **`StepType`:** 16 values — `LOCATION_CHECK`, `PARKING_LOCATION`, `GATE_ENTRY`, `BUILDING_ENTRY`, `RECEPTION_OR_SECURITY`, `LOBBY_NAVIGATION`, `ELEVATOR_ENTRY`, `STAIRS_ENTRY`, `FLOOR_NUMBER`, `CORRIDOR_OR_PATH`, `DOOR_IDENTIFICATION`, `DROP_OFF_POINT`, `UNIT_OR_DOOR_IDENTIFICATION`, `FLOOR_NAVIGATION`, `LANDMARK_REFERENCE`, `OTHER`
- **`GuidanceSet`:** Owner, title, status (`DRAFT`/`PUBLISHED`/`DISABLED`), address type, coordinates, metadata fields, versioning
- **`GuidanceStep`:** Ordered by `stepIndex`, has `stepType`, `contentType` (PHOTO/TEXT), instructions + translations, `StepImage`, `Overlay[]`, `locationData`, optional `publishedSnapshot`
- **`Overlay`:** Normalized x/y (0–1), type (`arrow`/`marker`), scale, rotation, optional label, `arrowDirection`
- **`addressConfig.ts`:** `ADDRESS_TYPE_STEP_CONFIG` maps each address type to allowed step types (with order hints like "Usually 1st"), metadata fields with multilingual labels. Key functions: `getStepTypesForAddressType()`, `getMetadataFieldConfigs()`

### `@guidenav/core` — Validation & Utilities

- **validation.ts:** `validateStepCount`, `validateImageFile`, `validateGuidanceTitle`, `validateStepInstructions`, `validateBuildingMetadata`, `validateStepOrder`
- **utils.ts:** `generateId`, `normalizeOverlayPosition`, `generateMapsUrl`, `formatAvailabilityTime`, `isLinkExpired`, `calculateExpiryDate`
- **guidance-snapshot.ts:** `buildStepPublishedSnapshot`, `stepDiffersFromSnapshot`, `hasUnpublishedStepChanges`

## Mobile App (apps/mobile) — DETAILED

### Tech Stack

- **Framework:** Expo (SDK 54) with expo-router for file-based routing
- **Platform:** iOS first (development build, not Expo Go). Android later.
- **Scope:** Recipient flow only (create/manage/publish/share guidance)
- **Firebase:** `@react-native-firebase/*` native modules (not Firebase JS SDK)
- **Auth:** WhatsApp OTP via Cloud Functions → Firebase custom token → `@react-native-firebase/auth`
- **Config:** `GoogleService-Info.plist` for iOS (from Firebase Console)
- **Language:** English and Arabic with RTL support
- **Styling:** `StyleSheet.create` per screen + `constants/theme.ts` tokens
- **State:** No Redux/Zustand — React Context (`AuthContext`, `LanguageContext`) + screen-local `useState`/`useRef`
- **Keyboard:** `react-native-keyboard-controller`
- **Images:** `expo-image`, `expo-image-picker`

### Route Structure

```
app/
├── _layout.tsx              # Root providers (Language → Auth) + root Stack
├── index.tsx                # Auth gate → redirect to dashboard or login
├── +not-found.tsx
├── (auth)/
│   ├── _layout.tsx
│   └── login.tsx            # WhatsApp OTP login
├── (tabs)/
│   ├── _layout.tsx          # Tabs with hidden tab bar; auth redirect
│   └── dashboard.tsx        # Home: list/filter/search guidance sets
├── guidance/
│   ├── _layout.tsx
│   ├── create.tsx           # Multi-step wizard: title → type → metadata
│   └── [id]/
│       ├── _layout.tsx
│       ├── edit.tsx          # Edit address: metadata + guidance steps list
│       ├── preview.tsx       # Courier-style preview; publish action
│       ├── share.tsx         # Share link creation, WhatsApp sharing
│       └── steps/
│           ├── _layout.tsx
│           └── [stepIndex].tsx  # Step builder: type → photo → overlays → instructions
├── settings.tsx             # Language, availability, sign out
└── support.tsx              # Support form + image uploads
```

### Navigation Flow

```
Login → Dashboard → Create (title → type → metadata) → Edit
                                                          ↓
Edit ← Step Builder (type → photo → arrows → instructions → save)
  ↓
Preview → Publish → Share (link, WhatsApp, copy)
```

- `router.push` for forward navigation, `router.replace` after create (so back doesn't go to create form), `router.back` from step builder
- `useFocusEffect` on edit/preview/share to reload data after returning from step builder
- Step builder: new step = `steps/[nextIndex]?addressType=X&userStepIndex=Y`, edit = `steps/0?edit=<stepId>`

### Component Organization

| Folder | Purpose |
|--------|---------|
| `components/dashboard/` | `AppHeader`, `FilterTabs`, `SearchInput`, `GuidanceSetCard`, `EmptyState` |
| `components/create/` | `StepIndicator`, `TitleStep`, `AddressTypeStep`, `MetadataStep` |
| `components/edit/` | `StepCard`, `StepThumbnail` |
| `components/steps/` | `StepTypeDropdown`, `PhotoUpload`, `PhotoEditorWithUpload`, `LocationPicker` |
| `components/overlay/` | `OverlayEditor`, `OverlayEditorModal`, `OverlayCanvas`, `ArrowOverlay`, `MarkerOverlay`, `OverlayTutorial` |
| `components/onboarding/` | `StepCreationCoachMarks` (tooltip flow for first-time step creation) |
| `components/ui/` | `AppText`, `BackChevron`, `HomeButton`, `ScreenFooter`, `SupportFAB`, `LanguageSplash` |

### Services Layer (`services/`)

Uses `@react-native-firebase/*` native modules + Cloud Function calls.

| Service | Responsibility |
|---------|---------------|
| `services/firebase/config.ts` | Firestore instance |
| `services/auth/` | `sendWhatsAppOTP`, `verifyWhatsAppOTP`, `onAuthStateChange`, `signOut`, `devSignIn` |
| `services/users/` | `getOrCreateUser`, `getUser`, `updateUser` |
| `services/guidance/` | CRUD guidance sets/steps, `subscribeToGuidanceSets`, `publishGuidanceWithSteps`, `reorderGuidanceSteps`, `uploadStepImage`, `deleteStepImage` |
| `services/share-links/` | `createShareLink`, `getShareLinkForGuidance`, `deleteShareLink`, `buildShareUrl` |
| `services/support/` | `submitSupportRequest`, `uploadSupportAttachment` |

### Contexts

| Context | Provides |
|---------|----------|
| `AuthContext` | `firebaseUser`, `appUser`, `isLoading`, `isAuthenticated`, `signOut` |
| `LanguageContext` | `language` (en/ar), `isRTL`, `setLanguage`, `toggleLanguage`, `isSwitchingLanguage` |

Provider order in root layout: `LanguageProvider` → `AuthProvider` (auth depends on language sync).

### Custom Hooks

| Hook | Purpose |
|------|---------|
| `useGuidanceSets` | Firestore real-time subscription for user's guidance sets + steps map + filter counts |
| `useStepCreationOnboarding` | Coach mark flow for step builder (stepType → photo → mark → instruct → save) |
| `useFooterScrollPadding` | Bottom padding calculation for fixed footer components |

### i18n

- Uses `react-i18next` with `i18n/en.json` and `i18n/ar.json`
- Key namespaces: `common`, `auth`, `settings`, `dashboard`, `card`, `create`, `edit`, `preview`, `share`, `steps`, `location`, `overlay`, `onboarding`, `support`
- RTL handled via `LanguageContext` + `I18nManager.forceRTL` + app reload
- `AppText` component and `patchTextRTL.ts` utility for consistent text rendering

### Theme Constants (`constants/theme.ts`)

Single source of truth for `Colors`, `Spacing`, `FontSize`, `BorderRadius`. All screens use these tokens in `StyleSheet.create`.

## Important Patterns

- **Guidance lifecycle:** DRAFT → PUBLISHED → DISABLED
- **Share links:** SHA-256 token hashing; plain token returned once and never stored. Mobile creates via direct Firestore writes. Courier loading uses Cloud Functions.
- **Steps:** Ordered by `stepIndex`. Each address type has a recommended step order defined in `ADDRESS_TYPE_STEP_CONFIG`.
- **Overlay editor:** Full-screen modal for adding arrows and markers on photos. Arrows have direction (left/right/up/straight). Markers have optional labels.
- **Published snapshots:** When publishing, each step gets a frozen `publishedSnapshot`. Courier app shows snapshot data, not live data. `hasUnpublishedStepChanges()` detects drift for republish prompts.
- **Step builder onboarding:** Coach marks guide first-time users through the step creation process (select type → add photo → mark arrows → write instructions → save). Uses AsyncStorage flag.

## Development Commands

```bash
# Install dependencies
pnpm install

# Run mobile app (Expo dev server)
cd apps/mobile && npx expo start

# Build mobile dev build (iOS)
cd apps/mobile && eas build --profile development --platform ios

# Run all web apps in parallel
pnpm dev

# Run specific web app
pnpm dev:courier
pnpm dev:admin
pnpm dev:landing

# Deploy
pnpm deploy:all                    # all hosting targets
cd firebase && firebase deploy     # functions + rules

# Type checking
pnpm typecheck

# Lint
pnpm lint
```

## What NOT to Change

- Do not modify `apps/courier-app` — it is stable and not part of the mobile migration
- Do not modify `packages/services` to accommodate React Native — the mobile app has its own service layer
- Do not add Vue-specific code to `packages/types` or `packages/core`
- Do not change Firestore security rules unless a new collection is needed
- Do not use Firebase JS SDK in the mobile app — use `@react-native-firebase/*` native modules
