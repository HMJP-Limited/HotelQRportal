const phrases: Record<string, readonly [string, string]> = {
  Staff: ['Staff', 'الموظف'],
  'Total before loyalty points': [
    'Total before dem remove your points',
    'المجموع قبل خصم نقاط الولاء',
  ],
  'Payment authorised': ['Bank don approve payment', 'تم تفويض الدفع'],
  'Your bank has authorised payment. Your order is with the hotel.': [
    'Your bank don approve payment. Hotel don get your order.',
    'فوّض البنك الدفع. تسلّم الفندق طلبك.',
  ],
  'Back to cart': ['Go back to basket', 'العودة إلى السلة'],
  'Review & confirm': ['Check and confirm', 'المراجعة والتأكيد'],
  'One last look': ['Check am one last time', 'المراجعة الأخيرة'],
  Checkout: ['Finish your order', 'إتمام الطلب'],
  'Choose how to pay, confirm your details and review your order.': [
    'Choose how you wan pay, confirm your details and check your order.',
    'اختر طريقة الدفع وأكّد بياناتك وراجع طلبك.',
  ],
  'How would you like to pay?': ['How you wan pay?', 'كيف ترغب في الدفع؟'],
  'Payments are unavailable. Please contact hotel staff.': [
    'Payment no dey available now. Abeg talk to hotel staff.',
    'الدفع غير متاح حالياً. يرجى التواصل مع موظفي الفندق.',
  ],
  'Final allergen acknowledgement': ['Confirm your allergy warnings', 'تأكيد تنبيهات الحساسية'],
  'Confirm every allergen warning again at checkout.': [
    'Abeg confirm each allergy warning before you order.',
    'أكّد جميع تنبيهات الحساسية قبل إرسال الطلب.',
  ],
  'Bank transfer to the hotel': ['Transfer money to the hotel', 'تحويل مصرفي إلى الفندق'],
  'Pay by POS terminal': ['Pay with POS machine', 'الدفع عبر جهاز نقاط البيع'],
  'Online payment': ['Pay online', 'الدفع الإلكتروني'],
  'Charge to my room': ['Put am for my room bill', 'إضافة إلى فاتورة الغرفة'],
  'Cash on delivery': ['Pay cash when e reach', 'الدفع نقداً عند التوصيل'],
  'Email for the hosted payment': ['Email for online payment', 'البريد الإلكتروني للدفع'],
  'Split this payment across cards or bank methods': [
    'Share this payment across cards or bank accounts',
    'تقسيم الدفعة بين بطاقات أو حسابات',
  ],
  'Amount for the first payment': ['How much for the first payment', 'مبلغ الدفعة الأولى'],
  'The order reaches the kitchen only after all payment parts are verified.': [
    'Kitchen go get the order after all your payments clear.',
    'يصل الطلب إلى المطبخ بعد التحقق من جميع الدفعات.',
  ],
  'Room number': ['Your room number', 'رقم الغرفة'],
  'Guest name on the room': ['Name wey dem use book the room', 'اسم النزيل المسجل للغرفة'],
  'Delivery & billing': ['Delivery and bill', 'التوصيل والفوترة'],
  'Schedule delivery for later': ['Choose when you want delivery', 'جدولة التوصيل لاحقاً'],
  'Delivery date and time': ['Day and time for delivery', 'تاريخ ووقت التوصيل'],
  "Available up to 30 days ahead and subject to that daypart's menu.": [
    'You fit choose up to 30 days ahead if the food dey available for that time.',
    'يمكن الجدولة حتى 30 يوماً حسب قائمة الطعام المتاحة في ذلك الوقت.',
  ],
  'Redeem loyalty points': ['Use your loyalty points', 'استخدام نقاط الولاء'],
  'Membership code': ['Your membership code', 'رمز العضوية'],
  'Loyalty PIN': ['Your loyalty PIN', 'الرقم السري للولاء'],
  'Points to redeem': ['Points wey you wan use', 'النقاط المراد استخدامها'],
  'Points are verified and reserved only when you place the order.': [
    'We go check and reserve the points when you send your order.',
    'يتم التحقق من النقاط وحجزها عند إرسال الطلب.',
  ],
  'Bill a company or government entity': [
    'Make the bill for company or government',
    'إصدار فاتورة لشركة أو جهة حكومية',
  ],
  'Buyer type': ['Who dey buy', 'نوع المشتري'],
  Business: ['Company', 'شركة'],
  Government: ['Government', 'جهة حكومية'],
  'Buyer TIN': ['Buyer tax number', 'الرقم الضريبي للمشتري'],
  'Legal buyer name': ['Buyer registered name', 'الاسم القانوني للمشتري'],
  'Send order updates by SMS (optional)': [
    'Send me order updates by text if I choose',
    'إرسال تحديثات الطلب برسائل نصية (اختياري)',
  ],
  'Mobile number, including country code': [
    'Phone number with country code',
    'رقم الهاتف مع رمز الدولة',
  ],
  'Email for payment retry': ['Email to try payment again', 'البريد الإلكتروني لإعادة الدفع'],
  'Order total': ['Your total', 'إجمالي الطلب'],
  'Open saved order': ['Open the order we save', 'فتح الطلب المحفوظ'],
  'Starting payment…': ['Payment dey start…', 'جارٍ بدء الدفع…'],
  'Confirming your order…': ['We dey confirm your order…', 'جارٍ تأكيد الطلب…'],
  'Retry secure payment': ['Try secure payment again', 'إعادة محاولة الدفع الآمن'],
  'Continue to secure payment': ['Go pay securely', 'متابعة الدفع الآمن'],
  'Place order': ['Send order', 'إرسال الطلب'],
  'SMS updates are optional.': [
    'Na you go choose if you want text updates.',
    'تحديثات الرسائل النصية اختيارية.',
  ],
  'Enter a first payment greater than zero and less than the order total, using the charge currency.':
    [
      'Enter amount above zero but below the total, for the currency wey you go pay.',
      'أدخل دفعة أولى أكبر من صفر وأقل من الإجمالي بعملة الدفع.',
    ],
  'Your order is saved, but payment could not be started. Retry payment or open the saved order.': [
    'We don save your order. Payment no start. Try again or open your order.',
    'تم حفظ طلبك وتعذر بدء الدفع. أعد المحاولة أو افتح الطلب المحفوظ.',
  ],
  'We could not confirm the checkout response. Retry with the same request, or check your order history.':
    [
      'We never confirm the response. Try the same request again or check your orders.',
      'تعذر تأكيد نتيجة الدفع. أعد محاولة الطلب نفسه أو تحقق من سجل طلباتك.',
    ],
  'Review your order': ['Check your order', 'راجع طلبك'],
  'Order summary': ['Your order summary', 'ملخص الطلب'],
  'Edit cart': ['Change your basket', 'تعديل السلة'],
  'items · view details': ['items · see details', 'أصناف · عرض التفاصيل'],
  'Saved option': ['Choice wey you save', 'خيار محفوظ'],
  'Contains:': ['E get:', 'يحتوي على:'],
  Bank: ['Bank', 'المصرف'],
  'Account holder': ['Name for the account', 'اسم صاحب الحساب'],
  'Account number': ['Account number', 'رقم الحساب'],
  'Copy account number': ['Copy account number', 'نسخ رقم الحساب'],
  Copied: ['E don copy', 'تم النسخ'],
  'Select and copy the account number.': [
    'Select the account number and copy am.',
    'حدّد رقم الحساب وانسخه.',
  ],
  'Amount to pay': ['Money to pay', 'المبلغ المستحق'],
  'Place your order first. Use the order number as your transfer reference.': [
    'Send your order first. Use your order number as transfer reference.',
    'أرسل الطلب أولاً ثم اكتب رقمه في مرجع التحويل.',
  ],
  'Ask outlet staff for the hotel’s verified account before transferring.': [
    'Ask outlet staff for the correct hotel account before you transfer.',
    'اطلب الحساب المعتمد للفندق من موظفي المنفذ قبل التحويل.',
  ],
  'Staff will bring the terminal when they deliver your order.': [
    'Staff go bring POS when dem deliver your order.',
    'سيحضر الموظف جهاز الدفع عند توصيل طلبك.',
  ],
  'After placing your order, pay at the outlet cashier.': [
    'After you send your order, pay for the outlet cashier desk.',
    'بعد إرسال الطلب، ادفع عند صندوق المنفذ.',
  ],
  'After placing your order, ask outlet staff where to pay by terminal.': [
    'After you order, ask outlet staff where you go pay with POS.',
    'بعد إرسال الطلب، اسأل موظفي المنفذ أين تدفع بالجهاز.',
  ],
  'Awaiting staff confirmation': ['Staff never confirm payment yet', 'بانتظار تأكيد الموظف للدفع'],
  'Payment confirmed': ['Dem don confirm payment', 'تم تأكيد الدفع'],
  'Transfer reference': ['Transfer reference', 'مرجع التحويل'],
  Order: ['Order', 'الطلب'],
  Total: ['Total money', 'الإجمالي'],
  'FIRS e-invoice': ['FIRS electronic invoice', 'فاتورة FIRS الإلكترونية'],
  'Status:': ['How e stand:', 'الحالة:'],
  'Invoice:': ['Invoice:', 'الفاتورة:'],
  'Reference:': ['Reference:', 'المرجع:'],
  'View receipt': ['See receipt', 'عرض الإيصال'],
  'Back to menu': ['Go back to menu', 'العودة للقائمة'],
  'Order status': ['How your order stand', 'حالة الطلب'],
  Receipt: ['Your receipt', 'إيصال'],
  'Items (VAT included)': ['Items (VAT don join)', 'الأصناف (شاملة الضريبة)'],
  'of which VAT': ['VAT wey join', 'الضريبة المشمولة'],
  'Service charge': ['Service charge', 'رسوم الخدمة'],
  Gratuity: ['Tip', 'الإكرامية'],
  'Hotel TIN:': ['Hotel tax number:', 'الرقم الضريبي للفندق:'],
  'Buyer:': ['Buyer:', 'المشتري:'],
  'Buyer TIN:': ['Buyer tax number:', 'الرقم الضريبي للمشتري:'],
  'Receipt paper size': ['Paper size for receipt', 'حجم ورق الإيصال'],
  'hotel default': ['hotel normal size', 'الخيار الافتراضي للفندق'],
  'Download receipt PDF': ['Download your PDF receipt', 'تنزيل الإيصال بصيغة PDF'],
  'Print at actual size (100%) and select matching paper in your printer settings.': [
    'Print for actual size (100%) and choose the same paper size for your printer.',
    'اطبع بالحجم الفعلي (١٠٠٪) واختر حجم الورق المطابق في إعدادات الطابعة.',
  ],
  'FIRS invoice verification QR': ['QR for checking FIRS invoice', 'رمز التحقق من فاتورة FIRS'],
  'Live updates connected': ['Live updates don connect', 'التحديثات المباشرة متصلة'],
  'Reconnecting…': ['E dey connect again…', 'جارٍ إعادة الاتصال…'],
  'Order progress': ['How your order dey go', 'تقدم الطلب'],
  'Order received': ['Dem don receive your order', 'تم استلام الطلب'],
  'Preparing your food': ['Kitchen dey prepare your food', 'جارٍ تحضير طعامك'],
  Ready: ['E don ready', 'جاهز'],
  'On the way': ['E dey come', 'في الطريق'],
  Delivered: ['Dem don deliver am', 'تم التوصيل'],
  About: ['About', 'حوالي'],
  minutes: ['minutes', 'دقائق'],
  'Your runner is approaching.': ['The person wey dey deliver don near.', 'موظف التوصيل يقترب.'],
  'Enable order alerts': ['Turn on order alerts', 'تفعيل تنبيهات الطلب'],
  'Cancel order': ['Cancel your order', 'إلغاء الطلب'],
  'Order again': ['Order am again', 'إعادة الطلب'],
  'Call waiter': ['Call waiter', 'استدعاء النادل'],
  'Request bill': ['Ask for bill', 'طلب الفاتورة'],
  'Allergy clarification': ['Ask about allergy', 'استفسار عن الحساسية'],
  'Ask the kitchen a short question about an allergy on this order.': [
    'Ask kitchen about any allergy for this order.',
    'اطرح على المطبخ سؤالاً عن الحساسية في هذا الطلب.',
  ],
  'Message to kitchen': ['Message for kitchen', 'رسالة إلى المطبخ'],
  'Send message': ['Send message', 'إرسال الرسالة'],
  Rating: ['Rate your order', 'التقييم'],
  'Feedback (optional)': ['Wetin you think (optional)', 'ملاحظات (اختياري)'],
  'Send feedback': ['Send your feedback', 'إرسال الملاحظات'],
  'Enabling…': ['E dey turn on…', 'جارٍ التفعيل…'],
  'Order status updated': ['Your order status don change', 'تم تحديث حالة طلبك'],
  'Play a sound for confirmation and status updates while this page is open': [
    'Make sound when dem get my order or the status change while this page dey open',
    'شغّل صوتاً عند تأكيد الطلب وتغيّر حالته ما دامت هذه الصفحة مفتوحة',
  ],
  'Enable order sounds': ['Turn on order sound', 'تفعيل صوت تحديثات الطلب'],
  'Mute order sounds': ['Mute order sound', 'كتم صوت تحديثات الطلب'],
  'Sound could not start. Check your browser audio settings.': [
    'Sound no start. Check your browser sound settings.',
    'تعذّر تشغيل الصوت. تحقّق من إعدادات الصوت في المتصفح.',
  ],
  'Order alerts enabled': ['Order alerts don dey on', 'تم تفعيل تنبيهات الطلب'],
  'Saving feedback…': ['We dey save your feedback…', 'جارٍ حفظ الملاحظات…'],
  'Thank you for your feedback': ['Thank you for telling us', 'شكراً لملاحظاتك'],
  'Sending…': ['E dey send…', 'جارٍ الإرسال…'],
  Sent: ['E don send', 'تم الإرسال'],
  'A team member has been called': ['We don call staff', 'تم استدعاء أحد الموظفين'],
  'Your bill was requested': ['We don ask for your bill', 'تم طلب الفاتورة'],
  'Your order is reserved but has not reached the kitchen. Complete payment to place it.': [
    'We don hold your order. Finish payment make e reach kitchen.',
    'تم حجز طلبك. أكمل الدفع لإرساله إلى المطبخ.',
  ],
  'Outstanding balance:': ['Money wey remain:', 'الرصيد المستحق:'],
  'Email for hosted payment': ['Email for online payment', 'البريد الإلكتروني للدفع'],
  'Amount for this payment (leave blank for the full balance)': [
    'Amount wey you wan pay (leave am empty to pay all)',
    'مبلغ الدفعة (اتركه فارغاً لدفع الرصيد كاملاً)',
  ],
  'Opening payment…': ['Payment dey open…', 'جارٍ فتح الدفع…'],
  'Pay securely': ['Pay safely', 'ادفع بأمان'],
  'Verifying your payment…': ['We dey check your payment…', 'جارٍ التحقق من الدفع…'],
  'We could not identify the order in this browser.': [
    'We no fit find this order for this browser.',
    'تعذر تحديد الطلب في هذا المتصفح.',
  ],
  'Payment verified. Your order is with the hotel.': [
    'Payment don clear. Hotel don get your order.',
    'تم التحقق من الدفع وأُرسل طلبك إلى الفندق.',
  ],
  'Verification is taking longer than expected. You can safely check the order again.': [
    'E dey take time to confirm. You fit check your order again.',
    'استغرق التحقق وقتاً أطول. يمكنك التحقق من الطلب مجدداً بأمان.',
  ],
  'Payment verification': ['We dey check payment', 'التحقق من الدفع'],
  'View order': ['See your order', 'عرض الطلب'],
  'Return to menu': ['Go back to menu', 'العودة للقائمة'],
  'Prices changed. Review the new total before placing your order.': [
    'Price don change. Check the new total before you order.',
    'تغيرت الأسعار. راجع الإجمالي الجديد قبل إرسال الطلب.',
  ],
  'Please check your details and try again.': [
    'Abeg check your details, then try again.',
    'راجع بياناتك ثم أعد المحاولة.',
  ],
  'Payment method is unavailable. Choose another method.': [
    'This payment no dey available. Choose another one.',
    'طريقة الدفع غير متاحة. اختر طريقة أخرى.',
  ],
  'Review the allergy warnings before ordering.': [
    'Check your allergy warnings before you order.',
    'راجع تحذيرات الحساسية قبل إرسال الطلب.',
  ],
  'Please check the room number and guest name.': [
    'Check the room number and name wey dem use book am.',
    'تحقق من رقم الغرفة واسم النزيل.',
  ],
  star: ['star', 'نجمة'],
  stars: ['stars', 'نجوم'],
  'Cancelling…': ['We dey cancel am…', 'جارٍ الإلغاء…'],
  'Order cancelled': ['Order don cancel', 'تم إلغاء الطلب'],
  'Push is not configured for this hotel': [
    'This hotel never set up alerts',
    'لم يفعّل الفندق التنبيهات',
  ],
  'Notification permission was not granted': [
    'Your browser no allow alerts',
    'لم يتم منح إذن التنبيهات',
  ],
  'Payment pending': ['Payment never clear', 'بانتظار الدفع'],
  Placed: ['Dem don get your order', 'تم استلام الطلب'],
  Accepted: ['Kitchen don accept am', 'تم قبول الطلب'],
  Preparing: ['Kitchen dey prepare am', 'قيد التحضير'],
  'Out for delivery': ['Your order dey come', 'خرج للتوصيل'],
  Completed: ['Order don finish', 'مكتمل'],
  Cancelled: ['Order don cancel', 'ملغى'],
  Voided: ['Dem don void this order', 'تم إبطال الطلب'],
  'Partially voided': ['Dem void part of this order', 'أُلغي جزء من الطلب'],
  'Completed with adjustment': ['Order don finish with adjustment', 'اكتمل الطلب مع تسوية'],
  'Receipt pending': ['Receipt never ready', 'الإيصال قيد الانتظار'],
  'Payment or FIRS clearance is still pending. Your order remains visible and safe.': [
    'Payment or FIRS clearance never finish. You still fit see your order.',
    'الدفع أو اعتماد الفاتورة قيد الانتظار. لا يزال بإمكانك متابعة الطلب.',
  ],
  'Return to order': ['Go back to order', 'العودة إلى الطلب'],
  'Rebuilding your cart…': ['We dey put your basket together again…', 'جارٍ إعداد سلتك مجدداً…'],
  'Sending request…': ['We dey send your request…', 'جارٍ إرسال الطلب…'],
};
export function guestText(language: string) {
  return (english: string) =>
    (language === 'pcm'
      ? phrases[english]?.[0]
      : language === 'ar'
        ? phrases[english]?.[1]
        : english) ?? english;
}
export function journeyError(language: string, error: unknown) {
  const t = guestText(language),
    e = error as { code?: string; message?: string } | null;
  if (language !== 'pcm' && language !== 'ar')
    return e?.message || t('Please check your details and try again.');
  if (e?.code?.includes('TOTAL') || e?.code?.includes('PRICE'))
    return t('Prices changed. Review the new total before placing your order.');
  if (e?.code?.includes('METHOD'))
    return t('Payment method is unavailable. Choose another method.');
  if (e?.code?.includes('ALLERGEN')) return t('Review the allergy warnings before ordering.');
  if (e?.code?.includes('ROOM')) return t('Please check the room number and guest name.');
  return e?.message && phrases[e.message]
    ? t(e.message)
    : t('Please check your details and try again.');
}
