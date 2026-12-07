import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import { doc, setDoc } from 'firebase/firestore';
import { app, db } from './firebaseConfig';

const VAPID_KEY = 'BLd3DoCZ-gKZeG3gc_I3Kk0DDhKQLiW9Kvu1tqr6XeUdXdQbLmT49qc8DSgRYi23xsPG8HZl1IqOe0_Brm0JxC4';

export const requestNotificationPermission = async (memberName) => {
  try {
    if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return;

    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: registration
    });

    if (token && memberName) {
      await setDoc(doc(db, 'fcmTokens', token), {
        token,
        member: memberName,
        updatedAt: new Date().toISOString()
      });
    }

    onMessage(messaging, (payload) => {
      if (payload?.notification?.title) {
        new Notification(payload.notification.title, {
          body: payload.notification.body || '',
          icon: '/band-hub-icon.png'
        });
      }
    });
  } catch (err) {
    console.error('FCM setup error:', err);
  }
};