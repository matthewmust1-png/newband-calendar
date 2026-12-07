import { initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getAuth } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyC7B1Ow2Ou6D92Lq-LwihttVUmsX9ZNPpA",
  authDomain: "newband-calendar.firebaseapp.com",
  projectId: "newband-calendar",
  storageBucket: "newband-calendar.firebasestorage.app",
  messagingSenderId: "813286930712",
  appId: "1:813286930712:web:f3bf56b925f59fb9d4866d"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const auth = getAuth(app);