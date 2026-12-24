package com.deutsia.pinfold.device;

import android.content.Context;
import android.content.res.Configuration;
import android.os.LocaleList;
import com.deutsia.pinfold.R;
import java.util.Locale;

/**
 * Finds the first of the phone's languages that Pinfold speaks. Android alone can stop at one that only the
 * web view has texts for, and the app would be in English although the next language is one of ours.
 */
final class Speech {
    private Speech() {}

    /** The same context, with texts in that language. */
    static Context of(Context context) {
        LocaleList list = context.getResources().getConfiguration().getLocales();
        if (list.size() < 2) return context;
        for (int i = 0; i < list.size(); i++) {
            Configuration one = new Configuration(context.getResources().getConfiguration());
            one.setLocales(new LocaleList(list.get(i)));
            Context speaking = context.createConfigurationContext(one);
            if (Locale.forLanguageTag(speaking.getString(R.string.language)).getLanguage().equals(list.get(i).getLanguage())) return speaking;
        }
        return context;
    }
}
