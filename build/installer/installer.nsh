; Vio: own texts for the welcome and finish pages, English (1033) and Polish (1045).
; NSIS picks the language from the system; anything other than Polish gets English.
; Saved as UTF-8 with BOM for the Polish letters.
LangString vioWelcomeTitle 1033 "Welcome to Vio"
LangString vioWelcomeTitle 1045 "Witaj w Vio"
LangString vioWelcomeText 1033 "You are about to install Vio, a calm and private browser.$\r$\n$\r$\nInside: a private mode that saves nothing, Tor tabs, ad and tracker blocking, and an encrypted password vault.$\r$\n$\r$\nClick Next to begin."
LangString vioWelcomeText 1045 "Za chwilę zainstalujesz Vio, spokojną i prywatną przeglądarkę.$\r$\n$\r$\nW środku: tryb prywatny, który niczego nie zapisuje, karty Tor, blokowanie reklam i trackerów oraz zaszyfrowany sejf haseł.$\r$\n$\r$\nKliknij Dalej, żeby zacząć."
LangString vioFinishTitle 1033 "Vio is ready"
LangString vioFinishTitle 1045 "Vio jest gotowe"
LangString vioFinishText 1033 "Installation complete. The Vio shortcut is waiting on the desktop and in the Start menu.$\r$\n$\r$\nEnjoy browsing."
LangString vioFinishText 1045 "Instalacja zakończona. Skrót Vio czeka na pulpicie i w menu Start.$\r$\n$\r$\nMiłego przeglądania."
LangString vioFinishRun 1033 "Start Vio now"
LangString vioFinishRun 1045 "Uruchom Vio teraz"
LangString vioUnWelcomeTitle 1033 "Uninstall Vio"
LangString vioUnWelcomeTitle 1045 "Odinstalowanie Vio"
LangString vioUnWelcomeText 1033 "Vio will be removed from this computer.$\r$\n$\r$\nYour bookmarks, passwords and settings stay on disk, so everything comes back if you reinstall."
LangString vioUnWelcomeText 1045 "Vio zostanie usunięte z tego komputera.$\r$\n$\r$\nTwoje zakładki, hasła i ustawienia zostają na dysku, więc po ponownej instalacji wszystko wróci."
!define MUI_WELCOMEPAGE_TITLE "$(vioWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(vioWelcomeText)"
!define MUI_FINISHPAGE_TITLE "$(vioFinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(vioFinishText)"
!define MUI_FINISHPAGE_RUN_TEXT "$(vioFinishRun)"
!define MUI_UNWELCOMEPAGE_TITLE "$(vioUnWelcomeTitle)"
!define MUI_UNWELCOMEPAGE_TEXT "$(vioUnWelcomeText)"

; Settings → Apps and the Start menu run the uninstaller without /S: show Vio's own window.
; It runs from %TEMP% and then calls this uninstaller again with /S. If anything fails,
; the standard uninstaller pages below still work.
!macro customUnInit
  ${IfNot} ${Silent}
    ${If} ${FileExists} "$INSTDIR\vio-uninstall.exe"
      ClearErrors
      CopyFiles /SILENT "$INSTDIR\vio-uninstall.exe" "$TEMP\vio-uninstall.exe"
      ${IfNot} ${Errors}
        SetOutPath $TEMP
        Exec '"$TEMP\vio-uninstall.exe" /uninstall "/dir=$INSTDIR"'
        ${IfNot} ${Errors}
          Quit
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; List Vio among the browsers in Windows "Default apps". This does not make it the default:
; only the user can do that in Settings.
!macro customInstall
  WriteRegStr HKCU "Software\Classes\VioHTML" "" "Vio HTML Document"
  WriteRegStr HKCU "Software\Classes\VioHTML\DefaultIcon" "" "$INSTDIR\uninstallerIcon.ico"
  WriteRegStr HKCU "Software\Classes\VioHTML\shell\open\command" "" '"$INSTDIR\Vio.exe" "%1"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio" "" "Vio"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\DefaultIcon" "" "$INSTDIR\uninstallerIcon.ico"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\shell\open\command" "" '"$INSTDIR\Vio.exe"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities" "ApplicationName" "Vio"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities" "ApplicationDescription" "Vio web browser"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities" "ApplicationIcon" "$INSTDIR\uninstallerIcon.ico"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities\URLAssociations" "http" "VioHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities\URLAssociations" "https" "VioHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Vio" "Software\Clients\StartMenuInternet\Vio\Capabilities"
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "Vio"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Vio"
    DeleteRegKey HKCU "Software\Classes\VioHTML"
  ${EndIf}
!macroend

; electron-builder shows no welcome page by default: add one (skipped on silent auto-updates).
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend
