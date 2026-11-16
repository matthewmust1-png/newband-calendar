const functions = require("firebase-functions/v1");
const admin = require("firebase-admin");
admin.initializeApp();

exports.notifyBandOnNewGig = functions.firestore
  .document('gigs/{gigId}')
  .onCreate(async (snap, context) => {
    const newGig = snap.data();

    try {
      // Find all the device tokens for the band members
      const usersSnapshot = await admin.firestore().collection('users').get();
      const tokens = [];

      usersSnapshot.forEach(doc => {
        const user = doc.data();
        // Use doc.id instead of user.uid to check against the user's name
        if (user.fcmToken && doc.id !== newGig.addedByUserId) {
          tokens.push(user.fcmToken);
        }
      });

      // Fire the push notifications
      if (tokens.length > 0) {
        // NEW MODERN SYNTAX: use a single 'message' object containing the tokens array
        const message = {
          notification: {
            title: "New CrossFire Gig Added! 🎸",
            body: `We are playing at ${newGig.venue} on ${newGig.date}. Check the app to mark your availability.`
          },
          tokens: tokens 
        };

        // Use the updated multicast command
        const response = await admin.messaging().sendEachForMulticast(message);
        console.log(`Notifications successfully pushed to ${response.successCount} devices.`);
      } else {
        console.log("No other band members have registered device tokens yet.");
      }
    } catch (error) {
      console.error("Error sending push notifications:", error);
    }
  });