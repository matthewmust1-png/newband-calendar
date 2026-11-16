import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyCjfTAbF6ZwVmIOABS_dVCPI7oyIin2hhw",
  authDomain: "crossfire-calendar.firebaseapp.com",
  projectId: "crossfire-calendar",
  storageBucket: "crossfire-calendar.firebasestorage.app",
  messagingSenderId: "89816632781",
  appId: "1:89816632781:web:4e5f49ef86815de2808884",
  measurementId: "G-R3EM8NY97Q"
};

// Add 'export' here!
export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const storage = getStorage(app);