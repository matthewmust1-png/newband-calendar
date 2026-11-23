const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
admin.initializeApp();

exports.notifyBandOnNewGig = functions.firestore
  .document('gigs/{gigId}')
  .onCreate(async (snap, context) => {
    const newGig = snap.data();

    try {
      const usersSnapshot = await admin.firestore().collection('users').get();
      const tokenSet = new Set();

      usersSnapshot.forEach(doc => {
        if (doc.id === newGig.addedByUserId) return;
        const user = doc.data();

        // Support both the new array and any legacy single token
        if (Array.isArray(user.fcmTokens)) {
          user.fcmTokens.forEach(t => tokenSet.add(t));
        }
        if (user.fcmToken) {
          tokenSet.add(user.fcmToken);
        }
      });

      const tokens = Array.from(tokenSet);

      if (tokens.length > 0) {
        const message = {
          notification: {
            title: "New CrossFire Gig Added! 🎸",
            body: `We are playing at ${newGig.venue} on ${newGig.date}. Check the app to mark your availability.`
          },
          webpush: {
            fcmOptions: {
              link: "https://crossfire-calendar.web.app"
            }
          },
          tokens: tokens 
        };

        const response = await admin.messaging().sendEachForMulticast(message);
        console.log(`Notifications pushed: ${response.successCount} succeeded, ${response.failureCount} failed.`);
      } else {
        console.log("No other band members have registered device tokens yet.");
      }
    } catch (error) {
      console.error("Error sending push notifications:", error);
    }
  });