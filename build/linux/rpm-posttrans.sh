#!/bin/bash
# The package was called moja-przegladarka up to 0.3.0. When that one goes away after an update, it
# takes the "vio" command along, so it is put back last.
if [ ! -e /usr/bin/vio ] && [ -x /opt/Vio/vio ]; then
    if type update-alternatives >/dev/null 2>&1; then
        update-alternatives --install /usr/bin/vio vio /opt/Vio/vio 100 || ln -sf /opt/Vio/vio /usr/bin/vio
    else
        ln -sf /opt/Vio/vio /usr/bin/vio
    fi
fi
exit 0
