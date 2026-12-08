/**
 * WhatsApp Notification Service
 * Sends notification messages to vendor/staff WhatsApp numbers.
 */

interface WhatsAppMessage {
  to: string;
  template: 'booking_new' | 'payout_approved' | 'payout_rejected' | 'staff_assigned' | 'branch_created' | 'system_alert';
  data?: Record<string, string>;
}

const WHATSAPP_TEMPLATES: Record<string, (data?: Record<string, string>) => string> = {
  booking_new: (data) =>
    `🔔 حجز جديد!\n\nالمنتج: ${data?.productName || '—'}\nالعميل: ${data?.customerName || '—'}\nالتاريخ: ${data?.startDate || '—'} إلى ${data?.endDate || '—'}\nالمبلغ: ${data?.amount || '—'} دج\n\nالرجاء مراجعة لوحة التحكم للمزيد من التفاصيل.`,

  payout_approved: (data) =>
    `✅ تمت الموافقة على طلب السحب!\n\nالمبلغ: ${data?.amount || '—'} دج\nالطريقة: ${data?.method || '—'}\nرقم الحساب: ${data?.accountNumber || '—'}\n\nسيتم التحويل قريباً.`,

  payout_rejected: (data) =>
    `❌ تم رفض طلب السحب!\n\nالمبلغ: ${data?.amount || '—'} دج\nالسبب: ${data?.reason || 'غير محدد'}\n\nيمكنك التواصل مع الدعم للمزيد من التفاصيل.`,

  staff_assigned: (data) =>
    `👋 تم تعيينك كموظف في متجر ${data?.vendorName || '—'}!\n\nالدور: ${data?.role || '—'}\nالفرع: ${data?.branchName || '—'}\n\nيمكنك الآن تسجيل الدخول والبدء في العمل.`,

  branch_created: (data) =>
    `🏢 تم إضافة فرع جديد!\n\nاسم الفرع: ${data?.branchName || '—'}\nالمدينة: ${data?.city || '—'}\nالعنوان: ${data?.address || '—'}\n\nالفرع الآن جاهز لاستقبال الطلبات.`,

  system_alert: (data) =>
    `⚠️ تنبيه من النظام!\n\n${data?.message || '—'}\n\n${data?.time || ''}`,
};

export const whatsappService = {
  /**
   * Send a WhatsApp notification to a phone number.
   */
  async send({ to, template, data }: WhatsAppMessage): Promise<{ success: boolean; error?: string }> {
    try {
      const message = WHATSAPP_TEMPLATES[template]?.(data) || '';
      if (!message) {
        return { success: false, error: 'Unknown template' };
      }

      // Call the backend API to send WhatsApp message
      const response = await fetch('/api/vendor/notifications/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ to, message, template }),
      });

      if (!response.ok) {
        return { success: false, error: `HTTP ${response.status}` };
      }

      return { success: true };
    } catch (error) {
      console.error('WhatsApp notification failed:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  },

  /**
   * Send booking new notification to vendor.
   */
  async notifyNewBooking(to: string, data: Record<string, string>) {
    return this.send({ to, template: 'booking_new', data });
  },

  /**
   * Send payout approved notification.
   */
  async notifyPayoutApproved(to: string, data: Record<string, string>) {
    return this.send({ to, template: 'payout_approved', data });
  },

  /**
   * Send payout rejected notification.
   */
  async notifyPayoutRejected(to: string, data: Record<string, string>) {
    return this.send({ to, template: 'payout_rejected', data });
  },

  /**
   * Send staff assigned notification.
   */
  async notifyStaffAssigned(to: string, data: Record<string, string>) {
    return this.send({ to, template: 'staff_assigned', data });
  },

  /**
   * Send branch created notification.
   */
  async notifyBranchCreated(to: string, data: Record<string, string>) {
    return this.send({ to, template: 'branch_created', data });
  },

  /**
   * Send system alert notification.
   */
  async notifySystemAlert(to: string, message: string, time?: string) {
    return this.send({ to, template: 'system_alert', data: { message, time: time || '' } });
  },
};
