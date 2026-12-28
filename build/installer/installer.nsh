; Vio: own texts for the welcome and finish pages, English (1033) and Polish (1045).
; English is the main language. The first window lets the user pick Polish.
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
LangString vioFinishDefault 1033 "Make Vio my default browser (opens Windows Settings)"
LangString vioFinishDefault 1045 "Ustaw Vio jako domyślną przeglądarkę (otworzy ustawienia Windows)"
!define MUI_WELCOMEPAGE_TITLE "$(vioWelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(vioWelcomeText)"
!define MUI_FINISHPAGE_TITLE "$(vioFinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(vioFinishText)"
!define MUI_FINISHPAGE_RUN_TEXT "$(vioFinishRun)"
!define MUI_UNWELCOMEPAGE_TITLE "$(vioUnWelcomeTitle)"
!define MUI_UNWELCOMEPAGE_TEXT "$(vioUnWelcomeText)"


!ifndef BUILD_UNINSTALLER
  !define MUI_FINISHPAGE_SHOWREADME ""
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "$(vioFinishDefault)"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION vioDefaultBrowser
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  ; Windows lets only the user choose the default browser, so this opens Vio's page there.
  Function vioDefaultBrowser
    ExecShell "open" "ms-settings:defaultapps?registeredAppUser=Vio"
  FunctionEnd

  ; Asked once, with English selected. Updates and the elevated copy keep the answer.
  !macro preInit
    StrCpy $LANGUAGE 1033
    ReadRegStr $0 HKCU "Software\Vio" "InstallerLanguage"
    ${If} $0 == 1045
      StrCpy $LANGUAGE 1045
    ${EndIf}
    ${IfNot} ${Silent}
    ${AndIfNot} ${isUpdated}
    ${AndIfNot} ${UAC_IsInnerInstance}
      Push ""
      Push 1033
      Push "English"
      Push 1045
      Push "Polski"
      Push A
      LangDLL::LangDialog "Vio" "Choose the installer language."
      Pop $0
      ${If} $0 == "cancel"
        Abort
      ${EndIf}
      StrCpy $LANGUAGE $0
      WriteRegStr HKCU "Software\Vio" "InstallerLanguage" "$0"
    ${EndIf}
  !macroend
!endif

; Vio starts this installer with --updated after "Restart". Nothing to choose then, so no windows:
; it replaces the files and opens Vio again. An installation for all users still needs its UAC prompt.
!macro customInit
  ${If} ${isUpdated}
  ${AndIf} $installMode == "CurrentUser"
    SetSilent silent
  ${EndIf}
!macroend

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
  ; "Open with" for saved pages. Does not take the files over from another browser.
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities\FileAssociations" ".html" "VioHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities\FileAssociations" ".htm" "VioHTML"
  WriteRegStr HKCU "Software\Classes\.html\OpenWithProgids" "VioHTML" ""
  WriteRegStr HKCU "Software\Classes\.htm\OpenWithProgids" "VioHTML" ""
  WriteRegStr HKCU "Software\RegisteredApplications" "Vio" "Software\Clients\StartMenuInternet\Vio\Capabilities"
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "Vio"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Vio"
    DeleteRegValue HKCU "Software\Classes\.html\OpenWithProgids" "VioHTML"
    DeleteRegValue HKCU "Software\Classes\.htm\OpenWithProgids" "VioHTML"
    DeleteRegKey HKCU "Software\Classes\VioHTML"
    DeleteRegKey HKCU "Software\Vio"
  ${EndIf}
!macroend

; electron-builder shows no welcome page by default: add one (skipped on silent auto-updates).
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend
