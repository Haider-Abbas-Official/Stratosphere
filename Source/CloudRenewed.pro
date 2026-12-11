QT       += core gui
QT += network

greaterThan(QT_MAJOR_VERSION, 4): QT += widgets

CONFIG += c++17

RC_FILE = appicon.rc

TARGET = Stratosphere

# You can make your code fail to compile if it uses deprecated APIs.
# In order to do so, uncomment the following line.
#DEFINES += QT_DISABLE_DEPRECATED_BEFORE=0x060000    # disables all the APIs deprecated before Qt 6.0.0

SOURCES += \
    main.cpp \
    mainwindow.cpp

HEADERS += \
    mainwindow.h

FORMS += \
    mainwindow.ui

# Default rules for deployment.
qnx: target.path = /tmp/$${TARGET}/bin
else: unix:!android: target.path = /opt/$${TARGET}/bin
!isEmpty(target.path): INSTALLS += target

RESOURCES += \
    resource.qrc

# Deploy the browser and server sources beside the desktop executable.
CONFIG(debug, debug|release) {
    cloudOutput = debug
} else {
    cloudOutput = release
}
cloudServer.files = $$PWD/Cloud/server.js $$PWD/Cloud/transfers.js $$PWD/Cloud/package.json $$PWD/Cloud/package-lock.json
cloudServer.path = $$OUT_PWD/$$cloudOutput/Cloud
cloudWeb.files = $$PWD/Cloud/public/index.html $$PWD/Cloud/public/new.css $$PWD/Cloud/public/transfers-ui.js $$PWD/Cloud/public/pocket-ui.js $$PWD/Cloud/public/logo.svg $$PWD/Cloud/public/stratosphere-sky.jpg
cloudWeb.path = $$OUT_PWD/$$cloudOutput/Cloud/public
COPIES += cloudServer cloudWeb
