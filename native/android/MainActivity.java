package com.mohamedgamal.taleen;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(TaleenUpdatePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
