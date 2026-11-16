import { getMessaging, getToken } from "firebase/messaging";
import { doc, setDoc } from "firebase/firestore";
import { db, app } from "./firebaseConfig";

const messaging = getMessaging(app);

export const requestNotificationPermission = async (userId) => {
  try {
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      const token = await getToken(messaging, { 
        vapidKey: "BNlYMvzoxCro7hWVLjckvOYE1CWCaYEV1gtsz18YG3E2qr3lFIE1AwuZA4XwtEMdBbpf1CxvemL1ZvevJeaHMD0" 
      });

      if (token) {
        const userRef = doc(db, "users", userId);
        // Using setDoc with { merge: true } creates the doc if missing, or updates it if it exists
        await setDoc(userRef, { fcmToken: token }, { merge: true });
        console.log("Notification permission granted and token saved.");
      }
    }
  } catch (error) {
    console.error("Failed to get push token", error);
  }
};