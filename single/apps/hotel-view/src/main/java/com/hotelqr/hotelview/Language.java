package com.hotelqr.hotelview;

import java.util.Locale;

final class Language {
  static final String[] names = {"Device", "English", "Français", "العربية", "Naijá"};
  static final String[][] tabs = {
    {"Accueil", "Ventes", "Finances", "Analyse", "Rapports"},
    {"الرئيسية", "المبيعات", "المالية", "التحليل", "التقارير"},
    {"Home", "Sales", "Money", "Check", "Reports"}
  };
  static final String[][] routes = {
    {"performance", "Résultats et trésorerie", "الربح والتدفقات النقدية", "Profit and cash"},
    {"finance", "État financier", "القائمة المالية", "Money report"},
    {"portfolio", "Portefeuille hôtelier", "مجموعة الفنادق", "All hotels"},
    {"cash", "Contrôle de caisse", "مراقبة النقد", "Check cash"},
    {"treasury", "Règlements", "التسويات", "Check payments"},
    {"expenses", "Dépenses", "المصروفات", "Money we spend"},
    {"refunds", "Remboursements", "المبالغ المستردة", "Money we return"},
    {"tax", "TVA et service", "الضريبة ورسوم الخدمة", "VAT and service charge"},
    {"categories", "Ventes par catégorie", "أداء الفئات", "Sales by category"},
    {"products", "Analyse des produits", "تحليل المنتجات", "How products sell"},
    {"inventory", "Contrôle du stock", "مراقبة المخزون", "Check stock"},
    {"destinations", "Chambres et tables", "الغرف والطاولات", "Room and table sales"},
    {"guest", "Expérience client", "تجربة الضيوف", "Guest experience"},
    {"shift", "Rapport de quart", "تقرير الوردية", "Shift report"},
    {"people", "Performance du personnel", "أداء الموظفين", "How staff dey work"},
    {"health", "État du système", "حالة النظام", "Check system"},
    {"trends", "Tendances des ventes", "اتجاهات المبيعات", "Sales trend"},
    {"exceptions", "Écarts de recettes", "استثناءات الإيرادات", "Sales wey need check"},
    {"variance", "Écarts de caisse", "فروقات الصندوق", "Cash difference"},
    {"evidence", "Justificatifs de paiement", "إثبات الدفع", "Payment proof"},
    {"operations", "Performance du service", "أداء الخدمة", "Service performance"},
    {"accountability", "Journal d’audit", "سجل التدقيق", "Who do wetin"},
    {"hospitality", "Services et petit déjeuner", "الخدمات والإفطار", "Requests and breakfast"},
    {"scores", "Bilan du personnel", "تقييم الموظفين", "Staff score"},
    {"supply", "Rapprochement de stock", "مطابقة المخزون", "Balance stock"},
    {"prices", "Historique des prix", "سجل الأسعار", "How price change"},
    {"largeBills", "Commandes importantes", "الطلبات مرتفعة القيمة", "Big orders"}
  };

  static int selection(Home h) {
    return h.data.pref.getInt("navigationLanguage", 0);
  }

  static int index(Home h) {
    int selection = selection(h);
    if (selection > 0) return selection - 2;
    switch (Locale.getDefault().getLanguage()) {
      case "fr":
        return 0;
      case "ar":
        return 1;
      case "pcm":
        return 2;
      default:
        return -1;
    }
  }

  static String tab(Home h, int n, String original) {
    int i = index(h);
    return i < 0 ? original : tabs[i][n];
  }

  static String insight(Home h, String key, String original) {
    int i = index(h);
    if (i >= 0) for (String[] route : routes) if (route[0].equals(key)) return route[i + 1];
    return original;
  }

  static void choose(Home h) {
    h.choose(
        "Tabs and insight titles",
        names,
        n -> {
          h.data.pref.edit().putInt("navigationLanguage", n).apply();
          h.navigationState = -1;
          h.open(3);
        });
  }
}
