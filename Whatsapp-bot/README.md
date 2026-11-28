# Responder app

React Native (Expo Router) control app for the WhatsApp auto-responder in the parent directory. See `../README.md` for setup.

```sh
npm ci
npm start          # scan the QR code with Expo Go
npm run typecheck
npx expo lint
npm test
```

Routes live in `src/app/` (Home, Chats, Summary, Your voice). Shared server state is in `src/responder-context.tsx`, the API client in `src/api.ts`, and screen bodies in `src/screens/`.
