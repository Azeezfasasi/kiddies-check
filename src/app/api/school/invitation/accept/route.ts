import { withAudit } from "@/app/server/lib/audit";
import { type NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import SchoolMember from '@/app/server/models/SchoolMember';
import type { UserDocument } from '@/app/server/models/User';
import User from '@/app/server/models/User';
import { connectDB } from '@/app/server/db/connect';
import { subscribeToNewsletter } from '@/app/server/controllers/newsletterController';
import jwt from 'jsonwebtoken';
import { verifiedUserId } from '@/app/server/lib/requireAccess';
import { syncAccountRoleWithMembership } from '@/app/server/lib/schoolMembers';
import { linkWaitingChildren } from '@/app/server/lib/parentLinking';
import { explainMissingInvitation } from '@/app/server/lib/invitationStatus';
import School from '@/app/server/models/School';
import { setConsent } from '@/app/server/lib/whatsappConsent';
import { consentWording } from '@/utils/whatsapp';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key';
const JWT_EXPIRE = process.env.JWT_EXPIRE || '30d';

const generateToken = (userId) => {
  return jwt.sign({ id: userId }, JWT_SECRET, { expiresIn: JWT_EXPIRE });
};

/**
 * POST /api/school/invitation/accept
 * Accept a school invitation and complete registration for invited users
 * 
 * For existing members (signed in as userId): { memberId, userId, invitationToken }
 * For invited users: { invitationToken, schoolId, firstName, lastName, email, phone, password, confirmPassword }
 */
async function postHandler(request: NextRequest) {
  try {
    await connectDB();

    const body = await request.json();
    const { memberId, userId, invitationToken, schoolId, firstName, lastName, email, phone, password, confirmPassword } = body;

    // Handle existing user accepting invitation
    if (memberId && userId) {
      if (!mongoose.Types.ObjectId.isValid(userId)) {
        return NextResponse.json(
          { success: false, error: 'Invalid user ID' },
          { status: 400 }
        );
      }

      // Only the invited user can accept, and only with the invitation's token
      const signedInUserId = await verifiedUserId(request);
      if (!signedInUserId || signedInUserId !== String(userId)) {
        return NextResponse.json(
          { success: false, error: 'Sign in as the invited user to accept this invitation' },
          { status: 401 }
        );
      }

      if (!invitationToken) {
        return NextResponse.json(
          { success: false, error: 'Invitation token is required' },
          { status: 400 }
        );
      }

      // Verify the member exists, belongs to this user and matches the token
      const member = await SchoolMember.findOne({
        _id: memberId,
        user: userId,
        invitationToken,
      }).populate('school');

      if (!member) {
        return NextResponse.json(
          { success: false, error: 'Invitation not found' },
          { status: 404 }
        );
      }

      if (member.status !== 'invited') {
        return NextResponse.json(
          { success: false, error: 'This invitation has already been accepted' },
          { status: 409 }
        );
      }

      // Update member status
      member.status = 'active';
      member.acceptedAt = new Date();
      member.invitationToken = undefined;
      member.invitationExpires = undefined;
      await member.save();

      // Mark user as active if this is their first school, and approved: the school
      // approved them by inviting them
      const user = await User.findById(userId);
      if (user && (!user.isActive || user.approvalStatus !== 'approved')) {
        if (!user.isActive) {
          user.isActive = true;
          user.isEmailVerified = true;
        }
        if (user.approvalStatus !== 'approved') {
          user.approvalStatus = 'approved';
          user.approvedAt = new Date();
          user.approvedBy = member.invitedBy;
        }
        await user.save();
      }

      if (user) await syncAccountRoleWithMembership(user._id, member.role, member.school?._id || member.school);
      if (user) await linkWaitingChildren(user._id).catch((e) => console.error('Error linking children on accept:', e));

      return NextResponse.json(
        {
          success: true,
          message: 'Invitation accepted',
          data: member,
        },
        { status: 200 }
      );
    }

    // Handle invited user registration
    if (!invitationToken || !schoolId || !firstName || !lastName || !email || !phone || !password || !confirmPassword) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields for invitation acceptance' },
        { status: 400 }
      );
    }

    if (password !== confirmPassword) {
      return NextResponse.json(
        { success: false, error: 'Passwords do not match' },
        { status: 400 }
      );
    }

    if (!mongoose.Types.ObjectId.isValid(schoolId)) {
      return NextResponse.json(
        { success: false, error: 'Invalid school ID' },
        { status: 400 }
      );
    }

    // Find the school member record by invitation token
    const schoolMember = await SchoolMember.findOne({
      invitationToken,
      school: schoolId,
    }).populate('school').populate<{ user: UserDocument | null }>({ path: 'user', select: '+avatar' });

    if (!schoolMember) {
      const problem = await explainMissingInvitation(schoolId, email);
      return NextResponse.json({ success: false, ...problem }, { status: 404 });
    }

    if (schoolMember.status !== 'invited') {
      return NextResponse.json(
        { success: false, code: 'accepted', error: 'This invitation has already been used. Sign in with your email and password.' },
        { status: 409 }
      );
    }

    // Get or update the user
    let user: UserDocument | null = schoolMember.user;
    if (user && typeof user === 'string') {
      user = (await User.findById(user).select('+avatar')) as UserDocument | null;
    }

    const invitedEmail = user?.email;
    if (user) {
      // Update existing pending user
      user.firstName = firstName;
      user.lastName = lastName;
      user.email = email;
      user.phone = phone;
      user.password = password; // Will be hashed by pre-save hook
      user.isActive = true;
      user.isEmailVerified = true;
      user.schoolId = schoolId;
    } else {
      // This shouldn't happen if invitations are created correctly, but handle it
      user = new User({
        firstName,
        lastName,
        email: email.toLowerCase(),
        phone,
        password,
        schoolId,
        role: schoolMember.role || 'teacher',
        isActive: true,
        isEmailVerified: true,
      });
    }

    // The school approved this person by inviting them, so they don't wait for
    // platform registration approval like self-registered users.
    user.approvalStatus = 'approved';
    user.approvedAt = new Date();
    user.approvedBy = schoolMember.invitedBy;

    user.lastLogin = new Date(); // accepting the invite signs them in
    await user.save();

    // Auto-subscribe every new user to the newsletter
    try {
      await subscribeToNewsletter({ email: user.email, firstName: user.firstName, lastName: user.lastName });
    } catch (newsletterError) {
      console.error('Error auto-subscribing user to newsletter:', newsletterError);
      // Don't fail invitation acceptance if newsletter subscription fails
    }

    // Give the account the role they were invited with
    await syncAccountRoleWithMembership(user._id, schoolMember.role, schoolId);
    // Children the school added with the invited email (it may have been changed on the form)
    await linkWaitingChildren(user._id, invitedEmail ? [invitedEmail] : []).catch((e) => console.error('Error linking children on accept:', e));

    // WhatsApp alerts: only when an invited parent ticked the (unticked) box, for a usable number
    if (schoolMember.role === 'parent' && body.whatsappConsent === true && user.whatsapp?.phoneStatus === 'valid') {
      try {
        const school = await School.findById(schoolId).select('name').lean<{ name?: string } | null>();
        await setConsent(user, { status: 'granted', source: 'registration', wording: consentWording(school?.name), schoolId: String(schoolId) }, user);
      } catch (consentError) {
        console.error('Error recording WhatsApp consent on accept:', consentError.message);
      }
    }

    // Mark invitation as accepted
    schoolMember.status = 'active';
    schoolMember.acceptedAt = new Date();
    schoolMember.invitationToken = undefined;
    await schoolMember.save();

    // Generate JWT token
    const token = generateToken(user._id);

    return NextResponse.json(
      {
        success: true,
        message: 'Invitation accepted and profile completed',
        data: {
          token,
          user: {
            _id: user._id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            phone: user.phone,
            schoolId: user.schoolId,
            role: user.role,
            avatar: user.avatar,
          },
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Error accepting invitation:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to accept invitation',
      },
      { status: 500 }
    );
  }
}

export const POST = withAudit(postHandler);
