/**
 * Email Templates for KiddiesCheck Registration Workflow
 */

// Escape text people typed (feedback titles and comments) before putting it in an email
const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const emailTemplates = {
  // OTP Verification Email
  registrationOTP: (firstName, otp, schoolName) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .otp-box { background: white; border: 2px solid #667eea; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0; }
          .otp-code { font-size: 32px; font-weight: bold; color: #667eea; letter-spacing: 5px; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
          .warning { background: #fef3c7; padding: 10px 15px; border-radius: 5px; margin-top: 15px; color: #92400e; }
          .logo { font-size: 24px; font-weight: bold; color: white; margin-bottom: 10px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div class="logo">🎓 KiddiesCheck</div>
            <h2>Email Verification Required</h2>
          </div>
          <div class="content">
            <p>Hello ${firstName},</p>
            <p>Thank you for registering your school <strong>${schoolName}</strong> with KiddiesCheck. We're excited to have you onboard!</p>
            <p>To verify your email address, please use the following One-Time Password (OTP):</p>
            
            <div class="otp-box">
              <p style="margin: 0 0 10px 0; color: #666;">Your OTP Code:</p>
              <div class="otp-code">${otp}</div>
              <p style="margin: 10px 0 0 0; color: #999; font-size: 14px;"><strong>Valid for 10 minutes</strong></p>
            </div>

            <p>Enter this code on the KiddiesCheck verification page to proceed with your registration.</p>
            
            <div class="warning">
              <strong>⚠️ Security Notice:</strong><br>
              Never share this OTP with anyone. KiddiesCheck staff will never ask for your OTP.
            </div>

            <p>If you did not request this registration, please contact our support team immediately.</p>
            
            <hr>
            <p><small>Best regards,<br><strong>KiddiesCheck Team</strong></small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
            <p>This is an automated email. Please do not reply directly.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // Admin Notification - New Registration Pending
  adminPendingApproval: (firstName, lastName, email, schoolName, schoolModel, location, numberOfStudents, numberOfTeachers) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 20px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .details-box { background: white; border-left: 4px solid #667eea; padding: 15px; margin: 15px 0; }
          .label { font-weight: bold; color: #667eea; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
          .action-button { display: inline-block; background: #667eea; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; margin-top: 10px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h2>New School Registration - Pending Review</h2>
          </div>
          <div class="content">
            <p>Hello Admin,</p>
            <p>A new school has registered with KiddiesCheck and is awaiting your approval. Please review the details below:</p>
            
            <div class="details-box">
              <p><span class="label">Contact Person:</span> ${firstName} ${lastName}</p>
              <p><span class="label">Email:</span> ${email}</p>
              <p><span class="label">School Name:</span> ${schoolName}</p>
              <p><span class="label">School Model:</span> ${schoolModel}</p>
              <p><span class="label">Location:</span> ${location}</p>
              <p><span class="label">Number of Students:</span> ${numberOfStudents}</p>
              <p><span class="label">Number of Teachers:</span> ${numberOfTeachers}</p>
            </div>

            <p>This registration is pending approval. Please log in to your admin dashboard to review and approve/reject this application.</p>
            
            <a href="${process.env.FRONTEND_URL}/admin/pending-approvals" class="action-button">Review in Dashboard</a>

            <hr>
            <p><small>KiddiesCheck Admin System</small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // Approval Confirmation Email
  registrationApproved: (firstName, schoolName) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .success-box { background: #d1fae5; border: 2px solid #10b981; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0; }
          .success-icon { font-size: 48px; margin-bottom: 10px; }
          .success-title { font-size: 24px; font-weight: bold; color: #059669; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
          .action-button { display: inline-block; background: #667eea; color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin-top: 15px; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h2>🎉 Welcome to KiddiesCheck!</h2>
          </div>
          <div class="content">
            <p>Hello ${firstName},</p>
            
            <div class="success-box">
              <div class="success-icon">✓</div>
              <div class="success-title">Registration Approved!</div>
              <p style="margin: 10px 0 0 0; color: #047857;">Your application to register <strong>${schoolName}</strong> has been approved.</p>
            </div>

            <p>Great news! Your school registration has been approved by our administration team. You can now access your KiddiesCheck dashboard with full functionality.</p>

            <h3 style="color: #667eea;">What's Next?</h3>
            <ul>
              <li>Log in to your dashboard to set up your school profile</li>
              <li>Invite teachers and staff members to your account</li>
              <li>Create classrooms and manage students</li>
              <li>Access all KiddiesCheck features</li>
            </ul>

            <p>If you have any questions or need assistance, our support team is here to help!</p>

            <a href="${process.env.FRONTEND_URL}/dashboard" class="action-button">Access Your Dashboard</a>

            <hr>
            <p><small>Best regards,<br><strong>KiddiesCheck Team</strong></small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // Registration Rejected Email
  registrationRejected: (firstName, schoolName, rejectionReason) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 20px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .warning-box { background: #fef3c7; border: 2px solid #f59e0b; padding: 20px; border-radius: 8px; margin: 20px 0; }
          .warning-title { font-weight: bold; color: #d97706; margin-bottom: 10px; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
          .action-button { display: inline-block; background: #667eea; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px; margin-top: 10px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h2>Registration Status Update</h2>
          </div>
          <div class="content">
            <p>Hello ${firstName},</p>
            
            <div class="warning-box">
              <div class="warning-title">⚠️ Application Not Approved</div>
              <p>Unfortunately, your application to register ${schoolName} with KiddiesCheck could not be approved at this time.</p>
            </div>

            <h3>Reason for Rejection:</h3>
            <p>${rejectionReason}</p>

            <h3>What Can You Do?</h3>
            <p>You can:</p>
            <ul>
              <li>Review the feedback above and correct the issues</li>
              <li>Submit a new application with updated information</li>
              <li>Contact our support team if you have questions about the decision</li>
            </ul>

            <p>We encourage you to reach out to our support team for more detailed guidance on how to proceed.</p>

            <a href="${process.env.FRONTEND_URL}/contact" class="action-button">Contact Support</a>

            <hr>
            <p><small>Best regards,<br><strong>KiddiesCheck Team</strong></small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // Parent Attendance Notification Email
  parentAttendanceNotification: (parentName, studentName, studentPicture, status, schoolName, attendanceTime) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .student-box { background: white; border-left: 4px solid #667eea; padding: 20px; margin: 20px 0; border-radius: 8px; display: flex; align-items: center; gap: 15px; }
          .student-photo { width: 60px; height: 60px; border-radius: 50%; object-fit: cover; border: 3px solid #667eea; }
          .student-info h3 { margin: 0 0 5px 0; color: #667eea; }
          .student-info p { margin: 0; color: #666; }
          .status-badge { display: inline-block; padding: 8px 16px; border-radius: 20px; font-weight: bold; margin-top: 10px; }
          .status-present { background: #d1fae5; color: #065f46; }
          .status-late { background: #fef3c7; color: #92400e; }
          .status-absent { background: #fee2e2; color: #991b1b; }
          .time-info { background: #eff6ff; border-left: 4px solid #3b82f6; padding: 15px; margin: 15px 0; border-radius: 4px; }
          .time-info strong { color: #1e40af; }
          .school-name { text-align: center; color: #667eea; font-weight: bold; margin-top: 20px; padding-top: 15px; border-top: 2px solid #e5e7eb; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
          .icon { font-size: 24px; margin-right: 10px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div style="font-size: 32px; margin-bottom: 10px;">✓</div>
            <h2>Attendance Marked</h2>
            <p>Your child is in school</p>
          </div>
          <div class="content">
            <p>Hello ${parentName},</p>
            <p>We're writing to inform you that your child has been marked present for today.</p>
            
            <div class="student-box">
              ${studentPicture ? `<img src="${studentPicture}" alt="${studentName}" class="student-photo" crossorigin="anonymous">` : '<div style="width: 60px; height: 60px; border-radius: 50%; background: #667eea; display: flex; align-items: center; justify-content: center; color: white; font-size: 24px; border: 3px solid #667eea;">👤</div>'}
              <div class="student-info">
                <h3>${studentName}</h3>
                <p>${schoolName}</p>
                <span class="status-badge status-${status === 'present' ? 'present' : status === 'late' ? 'late' : 'absent'}">
                  ${status === 'present' ? '✓ Present' : status === 'late' ? '⏱ Late' : '✗ Absent'}
                </span>
              </div>
            </div>

            <div class="time-info">
              <strong>📅 Attendance Details:</strong><br>
              Status: <strong>${status.charAt(0).toUpperCase() + status.slice(1)}</strong><br>
              Date & Time: <strong>${new Date(attendanceTime).toLocaleString('en-GB', { 
                year: 'numeric',
                month: 'long', 
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                hour12: true
              })}</strong>
            </div>

            <p>If you have any questions or concerns about your child's attendance, please contact the school directly.</p>

            <div class="school-name">
              ${schoolName}
            </div>

            <hr>
            <p><small>Best regards,<br><strong>KiddiesCheck Team</strong></small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
            <p>This is an automated notification. Please do not reply to this email.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // Admin Password Reset Notification
  adminPasswordReset: (firstName, newPassword) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #1e3a8a 0%, #1e40af 100%); color: white; padding: 20px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .password-box { background: white; border: 2px solid #1e40af; padding: 20px; border-radius: 8px; text-align: center; margin: 20px 0; }
          .password { font-size: 24px; font-weight: bold; color: #1e40af; letter-spacing: 2px; word-break: break-all; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
          .warning { background: #fef3c7; padding: 10px 15px; border-radius: 5px; margin-top: 15px; color: #92400e; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h2>Your Password Has Been Changed</h2>
          </div>
          <div class="content">
            <p>Hello ${firstName},</p>
            <p>An administrator has changed the password on your KiddiesCheck account. Your new password is:</p>

            <div class="password-box">
              <div class="password">${newPassword}</div>
            </div>

            <div class="warning">
              <strong>⚠️ Security Notice:</strong><br>
              Please log in and change this password immediately. If you did not expect this change, contact your school administrator right away.
            </div>

            <hr>
            <p><small>Best regards,<br><strong>KiddiesCheck Team</strong></small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
            <p>This is an automated notification. Please do not reply to this email.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  feedbackNotification: ({ recipientName, studentName, schoolName, authorName, authorRole, title, comment, isReply }) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; border-radius: 8px 8px 0 0; text-align: center; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .feedback-box { background: white; border-left: 4px solid #667eea; padding: 20px; margin: 20px 0; border-radius: 8px; }
          .feedback-box h3 { margin: 0 0 8px 0; color: #667eea; }
          .feedback-box .meta { color: #666; font-size: 13px; margin-bottom: 12px; }
          .feedback-box .comment { white-space: pre-wrap; margin: 0; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h2>${isReply ? 'New reply on feedback' : 'New feedback'}</h2>
            <p>${escapeHtml(studentName)} · ${escapeHtml(schoolName)}</p>
          </div>
          <div class="content">
            <p>Hello ${escapeHtml(recipientName)},</p>
            <p>${escapeHtml(authorName)} (${escapeHtml(authorRole)}) ${isReply ? 'replied to feedback' : 'added feedback'} about <strong>${escapeHtml(studentName)}</strong>.</p>

            <div class="feedback-box">
              <h3>${escapeHtml(title)}</h3>
              <div class="meta">${isReply ? 'Reply' : 'Feedback'} from ${escapeHtml(authorName)}</div>
              <p class="comment">${escapeHtml(comment)}</p>
            </div>

            <p>Log in to KiddiesCheck to read the full conversation and reply.</p>

            <hr>
            <p><small>Best regards,<br><strong>KiddiesCheck Team</strong></small></p>
          </div>
          <div class="footer">
            <p>© 2026 KiddiesCheck. All rights reserved.</p>
            <p>This is an automated notification. Please do not reply to this email.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // bodyHtml must already be sanitised (sanitizeMessageHtml)
  schoolMessage: ({ schoolName, senderName, subject, bodyHtml, event, attachments, inboxUrl }) => `
    <!DOCTYPE html>
    <html>
      <head>
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%); color: white; padding: 24px 30px; border-radius: 8px 8px 0 0; }
          .header h2 { margin: 0 0 4px 0; font-size: 20px; }
          .header p { margin: 0; opacity: 0.9; font-size: 14px; }
          .content { background: #ffffff; padding: 30px; border: 1px solid #e5e7eb; border-top: 0; border-radius: 0 0 8px 8px; }
          .content img { max-width: 100%; height: auto; }
          .event { background: #eff6ff; border-left: 4px solid #2563eb; padding: 14px 16px; margin: 0 0 20px 0; border-radius: 4px; }
          .event strong { color: #1e3a8a; }
          .attachments { margin-top: 24px; padding-top: 16px; border-top: 1px solid #e5e7eb; }
          .button { display: inline-block; background: #2563eb; color: #ffffff !important; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: bold; margin-top: 20px; }
          .footer { text-align: center; font-size: 12px; color: #666; margin-top: 20px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h2>${escapeHtml(subject)}</h2>
            <p>${escapeHtml(schoolName)} &middot; from ${escapeHtml(senderName)}</p>
          </div>
          <div class="content">
            ${event?.date || event?.venue ? `
              <div class="event">
                ${event?.date ? `<div><strong>When:</strong> ${escapeHtml(new Date(event.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))}${event?.time ? `, ${escapeHtml(event.time)}` : ''}</div>` : ''}
                ${event?.venue ? `<div><strong>Where:</strong> ${escapeHtml(event.venue)}</div>` : ''}
              </div>` : ''}
            ${bodyHtml}
            ${attachments?.length ? `
              <div class="attachments">
                <strong>Attachments</strong>
                <ul>${attachments.map((a) => `<li><a href="${escapeHtml(a.url)}">${escapeHtml(a.name || 'Attachment')}</a></li>`).join('')}</ul>
              </div>` : ''}
            <a class="button" href="${escapeHtml(inboxUrl)}">Open in KiddiesCheck</a>
          </div>
          <div class="footer">
            <p>You received this because you are a member of ${escapeHtml(schoolName)} on KiddiesCheck.</p>
            <p>This is an automated message. Please do not reply to this email.</p>
          </div>
        </div>
      </body>
    </html>
  `,

  // Sent to the KiddiesCheck team when a school books a demo
  demoRequestAdmin: (d) => {
    const row = (label, value) => (value ? `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${escapeHtml(label)}</td><td style="padding:6px 0;color:#13224d">${escapeHtml(value)}</td></tr>` : '');
    const date = d.preferredDate ? new Date(`${d.preferredDate}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
    return `
    <!DOCTYPE html>
    <html><body style="font-family:Arial,sans-serif;line-height:1.6;color:#333;margin:0;padding:0;background:#fdf8ef">
      <div style="max-width:600px;margin:0 auto;padding:20px">
        <div style="background:#13224d;color:#fff;padding:24px 28px;border-radius:12px 12px 0 0">
          <p style="margin:0;color:#f5b83d;font-size:12px;letter-spacing:2px;text-transform:uppercase">New demo request</p>
          <h2 style="margin:6px 0 0 0;font-size:22px">${escapeHtml(d.schoolName)}</h2>
          <p style="margin:4px 0 0 0;opacity:.85">${escapeHtml([d.location, d.country].filter(Boolean).join(', '))}</p>
        </div>
        <div style="background:#fff;padding:24px 28px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 12px 12px">
          <table style="border-collapse:collapse;font-size:14px">
            ${row('Contact', `${d.name} (${d.role})`)}
            ${row('Email', d.email)}
            ${row('Phone', `${d.phone}${d.whatsapp ? ' · on WhatsApp' : ''}`)}
            ${row('Levels', d.schoolLevels.join(', '))}
            ${row('Students', d.studentCount)}
            ${row('Teachers', d.teacherCount)}
            ${row('Wants to see', d.interests.join(', '))}
            ${row('Uses today', d.currentSystem)}
            ${row('Demo', d.demoFormat)}
            ${row('Preferred day', date)}
            ${row('Preferred time', d.preferredTime)}
            ${row('Heard about us', d.referral)}
          </table>
          ${d.message ? `<div style="margin-top:16px;padding:12px 14px;background:#fdf8ef;border-left:4px solid #f5b83d;border-radius:6px;white-space:pre-wrap">${escapeHtml(d.message)}</div>` : ''}
          <a href="${escapeHtml(d.adminUrl)}" style="display:inline-block;margin-top:20px;background:#1e3a8a;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">Open demo requests</a>
        </div>
      </div>
    </body></html>`;
  },

  // Confirmation sent to the person who booked the demo
  demoRequestConfirmation: (d) => `
    <!DOCTYPE html>
    <html><body style="font-family:Arial,sans-serif;line-height:1.6;color:#333;margin:0;padding:0;background:#fdf8ef">
      <div style="max-width:600px;margin:0 auto;padding:20px">
        <div style="background:#13224d;color:#fff;padding:24px 28px;border-radius:12px 12px 0 0">
          <h2 style="margin:0;font-size:22px">Thank you, ${escapeHtml(d.name.split(' ')[0] || d.name)}!</h2>
          <p style="margin:4px 0 0 0;opacity:.85">Your KiddiesCheck demo request for ${escapeHtml(d.schoolName)} is in.</p>
        </div>
        <div style="background:#fff;padding:24px 28px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 12px 12px">
          <p>A member of our team will contact you within one working day to arrange a ${escapeHtml(d.demoFormat.toLowerCase())}${d.preferredTime ? `, ideally in the ${escapeHtml(d.preferredTime.split(' (')[0].toLowerCase())}` : ''}.</p>
          <p>We'll focus on what you told us matters most: <strong>${escapeHtml(d.interests.join(', '))}</strong>.</p>
          <p>If anything changes, just reply to our team at <a href="mailto:info@kiddiescheck.org">info@kiddiescheck.org</a> or call +234 813 838 6301.</p>
          <p style="margin-top:20px">Warm regards,<br/>The KiddiesCheck team</p>
        </div>
      </div>
    </body></html>`,
};

export default emailTemplates;
