#include "mainwindow.h"
#include "ui_mainwindow.h"
#include <QDesktopServices>
#include <QDir>
#include <QUrl>
#include <QFile>
#include <QUrl>
#include <QDateTime>
#include <QFileSystemModel>
#include <QHeaderView>
#include <QItemSelectionModel>
#include <QNetworkInterface>
#include <QHostAddress>
#include <QProcess>
#include <QScreen>
#include <fstream>
#include <QCloseEvent>
#include <QTimer>
#include <QDebug>
#include <QFileInfo>
#include <QSignalBlocker>
#include <QStatusBar>
using namespace std;

void MainWindow::TableViewSet()
{
    folderModel = new QFileSystemModel(this);
    folderModel->setFilter(folderModel->filter() | QDir::NoSymLinks);
    folderModel->setReadOnly(false);

    ui->tableView->setAcceptDrops(true);
    ui->tableView->setDragDropMode(QAbstractItemView::DragDrop);
    ui->tableView->setDefaultDropAction(Qt::CopyAction);
    ui->tableView->setDropIndicatorShown(true);
    ui->tableView->setDragEnabled(true);


    connect(ui->tableView, &QTableView::doubleClicked, this, [this](const QModelIndex &index) {
        if (isSharedItem(index))
            QDesktopServices::openUrl(QUrl::fromLocalFile(folderModel->filePath(index)));
    });
    connect(folderModel, &QFileSystemModel::rowsRemoved, this, [this] {
        if (ui->tableView->model() && !ui->tableView->rootIndex().isValid())
            prepareUploads();
    }, Qt::QueuedConnection);

    //-----------Styling Table---------------

    QHeaderView *header = ui->tableView->horizontalHeader();

    // Center text
    header->setDefaultAlignment(Qt::AlignCenter);

    // Font
    QFont font;
    font.setFamily("Segoe UI");
    font.setPointSize(10);
    font.setBold(true);

    header->setFont(font);

    prepareUploads();
}

bool MainWindow::prepareUploads()
{
    const QFileInfo currentFolder(uploads);
    QModelIndex root;
    if (!currentFolder.isSymLink() && !currentFolder.isJunction() && QDir().mkpath(uploads)) {
        root = folderModel->setRootPath(uploads);
    }

    if (!root.isValid() || QDir::cleanPath(folderModel->filePath(root)) != QDir::cleanPath(uploads)) {
        ui->tableView->setModel(nullptr);
        ui->pushButton_25->setEnabled(false);
        ui->pushButton_22->setEnabled(false);
        statusBar()->show();
        statusBar()->showMessage(tr("Could not open the shared files folder. Check that Cloud/uploads is a writable folder."));
        return false;
    }

    if (ui->tableView->model() != folderModel || ui->tableView->rootIndex() != root) {
        ui->tableView->setModel(folderModel);
        ui->tableView->setRootIndex(root);
        ui->tableView->hideColumn(2);
        ui->tableView->setColumnWidth(0, 475);
        ui->tableView->setColumnWidth(1, 100);
        ui->tableView->setColumnWidth(3, 150);
        ui->tableView->horizontalHeader()->setSectionResizeMode(QHeaderView::Fixed);
        connect(ui->tableView->selectionModel(), &QItemSelectionModel::currentChanged,
                this, &MainWindow::updateSharedSelection, Qt::UniqueConnection);
    }

    ui->pushButton_25->setEnabled(true);
    updateSharedSelection();
    if (auto *bar = findChild<QStatusBar *>()) {
        bar->clearMessage();
        bar->hide();
    }
    return true;
}

bool MainWindow::isSharedItem(const QModelIndex &index) const
{
    const QModelIndex root = ui->tableView->rootIndex();
    if (!root.isValid() || index.model() != folderModel || index.parent() != root)
        return false;

    const QFileInfo folder(uploads);
    const QFileInfo item = folderModel->fileInfo(index);
    return folder.isDir() && !folder.isSymLink() && !folder.isJunction() &&
           item.exists() && !item.isSymLink() && !item.isJunction();
}

void MainWindow::updateSharedSelection()
{
    ui->pushButton_22->setEnabled(isSharedItem(ui->tableView->currentIndex()));
}


void MainWindow::TrayIconSet()
{
    trayIcon = new QSystemTrayIcon(this);

    trayIcon->setIcon(windowIcon());
    trayIcon->show();

    connect(
        trayIcon,
        &QSystemTrayIcon::activated,
        this,
        [=](QSystemTrayIcon::ActivationReason reason)
        {
            if(reason ==
                QSystemTrayIcon::Trigger)
            {
                showNormal();
                activateWindow();
            }
        });
}


QString GetIP()
{
    QString port="";
    QString filePath = QCoreApplication::applicationDirPath() + "/Cloud/PORT.txt";

    QFile file(filePath);
    if (file.open(QIODevice::ReadWrite | QIODevice::Text)) {
        port = QString::fromUtf8(file.readLine().trimmed());
        file.close();
    }


    const QList<QHostAddress> addresses = QNetworkInterface::allAddresses();

    for (const QHostAddress &address : addresses)
    {
        if (address.protocol() ==
                QAbstractSocket::IPv4Protocol &&
            address !=
                QHostAddress::LocalHost)
        {
            return address.toString()+":"+port;
        }
    }


    return "127.0.0.1:"+port;
}


void MainWindow::saveDataRealtime()
{
    // Fetch the current text
    QString currentText = ui->textEdit->toPlainText();

    // Save to a file
    QString path = QCoreApplication::applicationDirPath() + "/Cloud";
    QFile file(path + "/Text.txt");

    if (file.open(QIODevice::WriteOnly | QIODevice::Text))
    {
        QTextStream out(&file);
        out << currentText;
        file.close();
    }
}

void MainWindow::loadData()
{
    QString path = QCoreApplication::applicationDirPath() + "/Cloud";
    QFile file(path + "/Text.txt");

    if (file.open(QIODevice::ReadOnly | QIODevice::Text))
    {
        QTextStream in(&file);

        ui->textEdit->blockSignals(true);
        ui->textEdit->setPlainText(in.readAll());
        ui->textEdit->blockSignals(false);

        file.close();
    }
}


void MainWindow::loadHtml()
{
    QString filePath = QCoreApplication::applicationDirPath() + "/Cloud/Pocket.html";
    QFile file(filePath);

    if(file.open(QIODevice::ReadOnly))
    {
        QTextStream in(&file);
        QString html = in.readAll();

        ui->textEdit_2->setHtml(html);

        file.close();
    }
}

void MainWindow::saveHtml()
{
    QString html = ui->textEdit_2->toHtml();

    QString filePath = QCoreApplication::applicationDirPath() + "/Cloud/Pocket.html";
    QFile file(filePath);

    if(file.open(QIODevice::WriteOnly))
    {
        QTextStream out(&file);
        out << html;
        file.close();
    }
}


//_______________MAIN WINDOW____________________

MainWindow::MainWindow(QWidget *parent)
    : QMainWindow(parent)
    , ui(new Ui::MainWindow)
{
    ui->setupUi(this);

    uploads = QDir(QCoreApplication::applicationDirPath()).filePath("Cloud/uploads");



    //_____________Scaling for Laptop___________________

    QSize screen = QGuiApplication::primaryScreen()->size();

    if(screen.width() <= 1366)
    {
        resize(1100,630);

        ui->pushButton_28->move(180, 550);
        ui->pushButton_27->move(480, 550);

        ui->textEdit_2->resize(721, 430);
        ui->textEdit->resize(721, 490);

        ui->pushButton_23->move(610, 250);
        ui->pushButton_24->move(420, 250);
        ui->pushButton_22->move(230, 250);
        ui->pushButton_25->move(40, 250);

        ui->tableView->resize(770, 191);

    }

    //________________________________


    setWindowIcon(QIcon(":/files/logo.ico"));
    this->setWindowTitle("Stratosphere");
    this->setFixedSize(this->size());

    nodeProcess = new QProcess(this);
    serverReadinessTimer = new QTimer(this);
    serverReadinessTimer->setInterval(100);
    readinessChecks = 0;
    shutdownRequested = false;

    connect(nodeProcess, &QProcess::started, this, [this]() {
        qDebug() << "Bundled Node started:" << nodeProcess->program()
                 << nodeProcess->arguments()
                 << "working directory:" << nodeProcess->workingDirectory();
        readinessChecks = 0;
        serverReadinessTimer->start();
    });

    connect(nodeProcess, &QProcess::errorOccurred, this,
            [this](QProcess::ProcessError error) {
                qDebug() << "Node process error:" << error
                         << nodeProcess->errorString()
                         << "program:" << nodeProcess->program()
                         << "working directory:" << nodeProcess->workingDirectory();
                serverReadinessTimer->stop();
                setCloudInactive();
            });

    connect(nodeProcess, &QProcess::readyReadStandardOutput, this, [this]() {
        const QByteArray output = nodeProcess->readAllStandardOutput();
        if (!output.isEmpty())
            qDebug().noquote() << "Node stdout:" << QString::fromLocal8Bit(output).trimmed();
    });

    connect(nodeProcess, &QProcess::readyReadStandardError, this, [this]() {
        const QByteArray output = nodeProcess->readAllStandardError();
        if (!output.isEmpty())
            qDebug().noquote() << "Node stderr:" << QString::fromLocal8Bit(output).trimmed();
    });

    connect(nodeProcess, qOverload<int, QProcess::ExitStatus>(&QProcess::finished), this,
            [this](int exitCode, QProcess::ExitStatus exitStatus) {
                const QByteArray standardOutput = nodeProcess->readAllStandardOutput();
                const QByteArray standardError = nodeProcess->readAllStandardError();
                if (!standardOutput.isEmpty())
                    qDebug().noquote() << "Node stdout before exit:" << QString::fromLocal8Bit(standardOutput).trimmed();
                if (!standardError.isEmpty())
                    qDebug().noquote() << "Node stderr before exit:" << QString::fromLocal8Bit(standardError).trimmed();

                qDebug() << "Node process finished. Exit code:" << exitCode
                         << "exit status:" << exitStatus
                         << "shutdown requested:" << shutdownRequested;
                if (!shutdownRequested)
                    qDebug() << "Node stopped unexpectedly; the cloud server is inactive.";

                shutdownRequested = false;
                serverReadinessTimer->stop();
                setCloudInactive();
            });

    connect(serverReadinessTimer, &QTimer::timeout, this, &MainWindow::checkServerReadiness);

    TableViewSet();
    TrayIconSet();
    loadData();

    ui->label_2->setText("Inactive");
    ui->label_3->setText("");
    ui->stackedWidget->setCurrentWidget(ui->page_7);

    connect(ui->textEdit, &QTextEdit::textChanged, this, &MainWindow::saveDataRealtime);
}




//____________Buttons________________

MainWindow::~MainWindow()
{
    serverReadinessTimer->stop();
    if (nodeProcess->state() != QProcess::NotRunning) {
        qDebug() << "Closing application: requesting Node shutdown.";
        shutdownRequested = true;
        nodeProcess->terminate();
        if (!nodeProcess->waitForFinished(3000)) {
            qDebug() << "Node did not exit gracefully while closing; killing process.";
            nodeProcess->kill();
            if (!nodeProcess->waitForFinished(3000))
                qDebug() << "Node process did not exit after kill during application shutdown.";
        }
    }
    delete ui;
}

void MainWindow::setCloudInactive()
{
    ui->label_2->setText("Inactive");
    ui->label_3->clear();
    ui->label_4->setStyleSheet("border-image: url(:/files/GUI/red_ball.png) 0 0 0 0 stretch;");

    QSignalBlocker blocker(ui->pushButton_26);
    ui->pushButton_26->setChecked(false);
}

void MainWindow::checkServerReadiness()
{
    if (nodeProcess->state() != QProcess::Running) {
        qDebug() << "Stopped waiting for server readiness because Node is no longer running.";
        serverReadinessTimer->stop();
        return;
    }

    const QString portFilePath = QDir(nodeProcess->workingDirectory()).filePath("PORT.txt");
    QFile portFile(portFilePath);
    if (portFile.open(QIODevice::ReadOnly | QIODevice::Text)) {
        bool isPortValid = false;
        const int port = QString::fromUtf8(portFile.readLine().trimmed()).toInt(&isPortValid);
        if (isPortValid && port >= 1 && port <= 65535) {
            serverReadinessTimer->stop();
            ui->label_3->setText(GetIP());
            ui->label_2->setText("Active");
            ui->label_4->setStyleSheet("border-image: url(:/files/GUI/green_ball.png) 0 0 0 0 stretch;");
            qDebug() << "Cloud server is ready on port" << port;
            return;
        }
    }

    ++readinessChecks;
    if (readinessChecks >= 150) {
        qDebug() << "Node started, but PORT.txt did not contain a valid port after 15 seconds.";
        serverReadinessTimer->stop();
        shutdownRequested = true;
        nodeProcess->terminate();
        QTimer::singleShot(3000, this, [this]() {
            if (shutdownRequested && nodeProcess->state() != QProcess::NotRunning) {
                qDebug() << "Node did not exit after readiness timeout; killing process.";
                nodeProcess->kill();
            }
        });
        setCloudInactive();
    }
}

void MainWindow::on_pushButton_6_clicked()
{
    ui->stackedWidget->setCurrentWidget(ui->stackedWidget->widget(0));
    ui->pushButton_6->setChecked(1);
    ui->pushButton_7->setChecked(0);
    ui->pushButton_8->setChecked(0);
}
void MainWindow::on_pushButton_7_clicked()
{
    ui->stackedWidget->setCurrentWidget(ui->stackedWidget->widget(1));
    ui->pushButton_6->setChecked(0);
    ui->pushButton_8->setChecked(0);
    ui->pushButton_7->setChecked(1);

    loadData();
}


void MainWindow::on_pushButton_8_clicked()
{
    ui->stackedWidget->setCurrentWidget(ui->stackedWidget->widget(2));
    ui->pushButton_6->setChecked(0);
    ui->pushButton_7->setChecked(0);
    ui->pushButton_8->setChecked(1);

    loadHtml();
}




//________________MAIN___________________


//------FOLDER--------
void MainWindow::on_pushButton_25_clicked()
{
    if (prepareUploads())
        QDesktopServices::openUrl(QUrl::fromLocalFile(uploads));
}


//------DELETE--------
void MainWindow::on_pushButton_22_clicked()
{
    QModelIndex index = ui->tableView->currentIndex();

    if (isSharedItem(index))
        folderModel->remove(index);

}

//------HIDE--------
void MainWindow::on_pushButton_24_clicked()
{
    hide();
}


//------Browser--------
void MainWindow::on_pushButton_23_clicked()
{
    QString link = ui->label_3->text();

    if (!link.isEmpty())
        QDesktopServices::openUrl(QUrl("http://" + link));
}


//------CLOUD ON/OFF--------
void MainWindow::on_pushButton_26_clicked(bool checked)
{
    if(checked)
    {
        QString path = QCoreApplication::applicationDirPath() + "/Cloud";
        QString nodePath = path + "/node.exe";
        QString serverPath = path + "/server.js";

        if (nodeProcess->state() != QProcess::NotRunning) {
            qDebug() << "Node is already running; ignoring duplicate cloud start request.";
            return;
        }

        if (!QFileInfo::exists(nodePath)) {
            qDebug() << "Cannot start cloud server: bundled Node executable is missing:" << nodePath;
            setCloudInactive();
            return;
        }
        if (!QFileInfo::exists(serverPath)) {
            qDebug() << "Cannot start cloud server: server script is missing:" << serverPath;
            setCloudInactive();
            return;
        }
        if (!QDir(path).exists()) {
            qDebug() << "Cannot start cloud server: Cloud working directory is missing:" << path;
            setCloudInactive();
            return;
        }
        if (!prepareUploads()) {
            setCloudInactive();
            return;
        }

        const QString portFilePath = QDir(path).filePath("PORT.txt");
        if (QFile::exists(portFilePath) && !QFile::remove(portFilePath)) {
            qDebug() << "Cannot start cloud server: failed to remove stale PORT.txt:" << portFilePath;
            setCloudInactive();
            return;
        }

        nodeProcess->setWorkingDirectory(path);
        shutdownRequested = false;
        readinessChecks = 0;
        nodeProcess->start(nodePath, QStringList() << serverPath);
        ui->label_2->setText("Starting ...");
        ui->label_3->clear();
        ui->label_4->setStyleSheet("border-image: url(:/files/GUI/red_ball.png) 0 0 0 0 stretch;");
        qDebug() << "Starting bundled Node:" << nodePath << "script:" << serverPath
                 << "working directory:" << path;

    }
    else
    {
        serverReadinessTimer->stop();
        if (nodeProcess->state() == QProcess::NotRunning) {
            setCloudInactive();
            return;
        }

        qDebug() << "Requesting graceful Node shutdown.";
        shutdownRequested = true;
        ui->label_2->setText("Stopping ...");
        nodeProcess->terminate();
        QTimer::singleShot(3000, this, [this]() {
            if (shutdownRequested && nodeProcess->state() != QProcess::NotRunning) {
                qDebug() << "Node did not exit after graceful shutdown; killing process.";
                nodeProcess->kill();
            }
        });
    }
}


//------Save Pocket-------
void MainWindow::on_pushButton_27_clicked()
{
    saveHtml();
}


//------Browser Pocket-------
void MainWindow::on_pushButton_28_clicked()
{
    QString filePath = QCoreApplication::applicationDirPath() + "/Cloud/Pocket.html";

    QDesktopServices::openUrl(
        QUrl::fromLocalFile(filePath)
        );
}















/*
 *        else
        {
            QProcess::startDetached(
                "node",
                QStringList() << "server.js",
                path,
                &pid
                );

            PermissionFile("true");
        }
 */


