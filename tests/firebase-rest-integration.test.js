const assert = require('node:assert/strict');
const test = require('node:test');

globalThis.window = globalThis;
globalThis.FIREBASE_DATABASE_URL = 'https://db.test';
require('../firebase-rest-integration.js');
const api = globalThis.firebaseRESTIntegration;

const signedInAs = (user) => {
    globalThis.firebaseAuth = {
        currentUser: null,
        onAuthStateChanged: (cb) => { setTimeout(() => cb(user)); return () => {}; },
    };
};

test('requests carry the login token', async () => {
    signedInAs({ getIdToken: async () => 'a b' });
    assert.equal(await api.withAuth('https://db.test/x.json'), 'https://db.test/x.json?auth=a%20b');
});

test('no request can be built without a login', async () => {
    signedInAs(null);
    await assert.rejects(api.withAuth('https://db.test/x.json'), /sign in/);
});
