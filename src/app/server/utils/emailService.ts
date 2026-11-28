/**
 * Email Service for KiddiesCheck using Brevo REST API
 * Handles sending transactional emails via Brevo API
 */

import emailTemplates from '../templates/emailTemplates';

const BREVO_API_KEY = process.env.BREVO_API_KEY;
const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const SENDER_EMAIL = process.env.BREVO_SENDER_EMAIL || 'info@resinbysaidat.com.ng';
const SENDER_NAME = process.env.BREVO_SENDER_NAME || 'KiddiesCheck';

/**
 * Helper function to send emails via Brevo REST API
 */
const sendEmailViaBrevo = async (toEmail, toName, subject, htmlContent) => {
  if (!BREVO_API_KEY) {
    throw new Error('BREVO_API_KEY is not configured');
  }

  const payload = {
    sender: {
      name: SENDER_NAME,
      email: SENDER_EMAIL,
    },
    to: [
      {
        email: toEmail,
        name: toName,
      },
    ],
    subject: subject,
    htmlContent: htmlContent,
  };

  try {
    const response = await fetch(BREVO_API_URL, {
      method: 'POST',
      headers: {
        'api-key': BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(`Brevo API error: ${response.statusText} - ${JSON.stringify(errorData)}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    throw new Error(`Failed to send email: ${error.message}`);
  }
};

/**
 * Send OTP Email
 */
export const sendOtpEmail = async (email, firstName, otp, schoolName) => {
  try {
    const result = await sendEmailViaBrevo(
      email,
      firstName,
      'KiddiesCheck - Email Verification Code (OTP)',
      emailTemplates.registrationOTP(firstName, otp, schoolName)
    );
    console.log('OTP email sent:', result);
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Error sending OTP email:', error);
    throw error;
  }
};

/**
 * Send Admin Notification Email - New Registration Pending
 */
export const sendAdminPendingNotification = async (
  adminEmail,
  firstName,
  lastName,
  userEmail,
  schoolName,
  schoolModel,
  location,
  numberOfStudents,
  numberOfTeachers
) => {
  try {
    const result = await sendEmailViaBrevo(
      adminEmail,
      'Admin',
      `[PENDING APPROVAL] New School Registration - ${schoolName}`,
      emailTemplates.adminPendingApproval(
        firstName,
        lastName,
        userEmail,
        schoolName,
        schoolModel,
        location,
        numberOfStudents,
        numberOfTeachers
      )
    );
    console.log('Admin notification email sent:', result);
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Error sending admin notification email:', error);
    throw error;
  }
};

/**
 * Send Registration Approved Email
 */
export const sendApprovalEmail = async (email, firstName, schoolName) => {
  try {
    const result = await sendEmailViaBrevo(
      email,
      firstName,
      '🎉 Your KiddiesCheck Registration Has Been Approved!',
      emailTemplates.registrationApproved(firstName, schoolName)
    );
    console.log('Approval email sent:', result);
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Error sending approval email:', error);
    throw error;
  }
};

/**
 * Send Registration Rejected Email
 */
export const sendRejectionEmail = async (email, firstName, schoolName, rejectionReason) => {
  try {
    const result = await sendEmailViaBrevo(
      email,
      firstName,
      'KiddiesCheck Registration Status Update',
      emailTemplates.registrationRejected(firstName, schoolName, rejectionReason)
    );
    console.log('Rejection email sent:', result);
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Error sending rejection email:', error);
    throw error;
  }
};

/**
 * Send Attendance Notification to Parent
 */
export const sendAttendanceNotificationToParent = async (
  parentEmail,
  parentName,
  studentName,
  studentPicture,
  status,
  schoolName,
  attendanceTime
) => {
  try {
    const result = await sendEmailViaBrevo(
      parentEmail,
      parentName,
      `Attendance Update: ${studentName} is ${status} for today`,
      emailTemplates.parentAttendanceNotification(
        parentName,
        studentName,
        studentPicture,
        status,
        schoolName,
        attendanceTime
      )
    );
    console.log('Attendance notification sent to parent:', parentEmail);
    return { success: true, messageId: result.messageId };
  } catch (error) {
    console.error('Error sending attendance notification email:', error);
    throw error;
  }
};

/**
 * Send a feedback or reply notification (to a parent or teacher)
 */
export const sendFeedbackNotificationEmail = async ({
  toEmail,
  toName,
  studentName,
  schoolName,
  authorName,
  authorRole,
  title,
  comment,
  isReply,
}) => {
  const subject = isReply ? `New reply on feedback for ${studentName}` : `New feedback for ${studentName}`;
  const result = await sendEmailViaBrevo(
    toEmail,
    toName,
    subject,
    emailTemplates.feedbackNotification({
      recipientName: toName,
      studentName,
      schoolName,
      authorName,
      authorRole,
      title,
      comment,
      isReply,
    })
  );
  return { success: true, messageId: result.messageId };
};

/**
 * Send the same email to many people in as few Brevo requests as possible (each person
 * gets their own copy; nobody sees the other addresses). Returns how many were accepted.
 */
export const sendBulkEmail = async (
  recipients: { email: string; name?: string }[],
  subject: string,
  htmlContent: string
): Promise<{ sent: number; failed: number }> => {
  if (!BREVO_API_KEY) throw new Error('BREVO_API_KEY is not configured');
  const valid = recipients.filter((r) => r.email && /.+@.+\..+/.test(r.email));
  const BATCH = 500; // Brevo allows up to 1000 message versions per request
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < valid.length; i += BATCH) {
    const batch = valid.slice(i, i + BATCH);
    try {
      const response = await fetch(BREVO_API_URL, {
        method: 'POST',
        headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: { name: SENDER_NAME, email: SENDER_EMAIL },
          subject,
          htmlContent,
          messageVersions: batch.map((r) => ({ to: [{ email: r.email, name: r.name || r.email }] })),
        }),
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`Brevo API error: ${response.status} ${detail}`);
      }
      sent += batch.length;
    } catch (error) {
      failed += batch.length;
      console.error('[Bulk email error]', error);
    }
  }
  return { sent, failed: failed + (recipients.length - valid.length) };
};

/**
 * Verify email service connection
 */
export const verifyEmailConnection = async () => {
  try {
    // Test by checking if API key is configured
    if (!BREVO_API_KEY) {
      console.error('Email service not configured: BREVO_API_KEY missing');
      return false;
    }
    console.log('Email service is ready (using Brevo REST API)');
    return true;
  } catch (error) {
    console.error('Email service verification failed:', error);
    return false;
  }
};

export default {
  sendOtpEmail,
  sendAdminPendingNotification,
  sendApprovalEmail,
  sendRejectionEmail,
  sendAttendanceNotificationToParent,
  sendFeedbackNotificationEmail,
  sendBulkEmail,
  verifyEmailConnection,
};
