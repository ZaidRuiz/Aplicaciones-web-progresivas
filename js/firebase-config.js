// js/firebase-config.js - Inicialización de Firebase y Cloud Firestore
const firebaseConfig = {
    apiKey: "AIzaSyBqQt06Xs2czQQgSAfqbpnwo6J8RcySEWk",
    authDomain: "devconnect-pwa-18213.firebaseapp.com",
    projectId: "devconnect-pwa-18213",
    storageBucket: "devconnect-pwa-18213.firebasestorage.app",
    messagingSenderId: "327699296863",
    appId: "1:327699296863:web:848bb791c591e0653161ea"
};

firebase.initializeApp(firebaseConfig);
const dbFirestore = firebase.firestore();
const POSTS_COLLECTION = 'posts';