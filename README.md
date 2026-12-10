# Gym Rhythm

Gym tracker for Jan and Ken: sets, reps and kg per exercise, Norwegian 4x4 cardio, weekly rhythm (3-4 weight sessions + 1 cardio, Monday to Sunday).
It is a home-screen web app for iPhone and works offline at the gym.

## Sharing between Jan and Ken (Firebase)

Workouts are saved on the phone first. When a person is signed in, the app also sends them to a Firestore database
and receives the other person's workouts. Offline changes wait on the phone and are sent when it is online again.

One-time setup (in Jan's Google account, free "Spark" plan is enough for two people):

1. Go to https://console.firebase.google.com and create a project (Google Analytics not needed).
2. **Build > Authentication > Get started > Sign-in method:** enable **Email/Password**.
   Then **Users > Add user** twice: one for Jan, one for Ken, each with a password.
3. **Build > Firestore Database > Create database** (production mode, a location in Europe, e.g. `eur3`).
4. **Firestore > Rules:** paste `firestore.rules` from this repo, replace `JAN_EMAIL_HERE` and `KEN_EMAIL_HERE`
   with the two emails from step 2, and click **Publish**. Do not commit the real emails here (this repo is public).
5. **Project settings > General > Your apps > Web (</>)**: register a web app and copy the `firebaseConfig` values
   into `firebase-config.js`. These values are not secret; the rules in step 4 are what protect the data.
6. On each iPhone open the app, tap the bar under the header, and sign in once.

Without step 5 the app runs exactly as before, with data on the phone only.

## Files

- `index.html` – the app
- `src/sync.js` – sync code; built into `firebase-sync.js` with `npm install && npm run build`
- `firebase-config.js` – Firebase web settings (filled in during setup)
- `firestore.rules` – who may read and write (only Jan and Ken)
- `sw.js` – offline cache for the app's own files
