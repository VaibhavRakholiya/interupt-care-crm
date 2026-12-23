/**
 * Firebase Realtime Database access over its REST API.
 * Holds the database URL and signs requests; crm-data.js does the reads and writes.
 */

window.firebaseRESTIntegration = {
    databaseURL: window.FIREBASE_DATABASE_URL,

    // `currentUser` can still be null immediately after page load even for a
    // persisted session, since Firebase restores auth state asynchronously, so
    // wait for the SDK's first onAuthStateChanged emission instead of guessing.
    async getIdToken() {
        const user = window.firebaseAuth.currentUser || await new Promise((resolve) => {
            const unsubscribe = window.firebaseAuth.onAuthStateChanged((u) => {
                unsubscribe();
                resolve(u);
            });
        });
        return user ? user.getIdToken() : null;
    },

    /** Appends the signed-in user's ID token so requests pass rules that require `auth != null`. */
    async withAuth(url) {
        const token = await this.getIdToken();
        return token ? `${url}?auth=${encodeURIComponent(token)}` : url;
    },
};
