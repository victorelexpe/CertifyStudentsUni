<?php
// Prepara el Moodle de prueba: servicio web de solo lectura, un curso con finalización y sus personas.
// Lo ejecuta scripts/upm-up.sh dentro del contenedor. Escribe el token en la última línea.
define('CLI_SCRIPT', true);
require('/var/www/html/config.php');
require_once($CFG->libdir . '/testing/generator/lib.php');
require_once($CFG->libdir . '/completionlib.php');
require_once($CFG->dirroot . '/webservice/lib.php');
require_once($CFG->dirroot . '/completion/criteria/completion_criteria_activity.php');
core\session\manager::set_user(get_admin());

set_config('enablewebservices', 1);
set_config('webserviceprotocols', 'rest');
set_config('enablecompletion', 1);

$service = $DB->get_record('external_services', ['shortname' => 'upmcertificados']);
if (!$service) {
    $webservice = new webservice();
    $serviceid = $webservice->add_external_service((object) [
        'name' => 'upmCertificados', 'shortname' => 'upmcertificados', 'enabled' => 1, 'restrictedusers' => 1,
        'downloadfiles' => 0, 'uploadfiles' => 0, 'requiredcapability' => '',
    ]);
    foreach (['core_user_get_users_by_field', 'core_enrol_get_users_courses', 'core_enrol_get_enrolled_users',
        'core_completion_get_course_completion_status'] as $function) {
        $webservice->add_external_function_to_service($function, $serviceid);
    }

    // Cuenta propia, con los permisos justos para leer.
    $generator = new testing_data_generator();
    $reader = $generator->create_user(['username' => 'upmcertificados', 'email' => 'servicio@example.com']);
    $system = context_system::instance();
    $role = create_role('upmCertificados', 'upmcertificados', 'Lee cursos, alumnos y finalización');
    set_role_contextlevels($role, [CONTEXT_SYSTEM]);
    foreach (['webservice/rest:use', 'moodle/course:view', 'moodle/course:viewparticipants', 'moodle/user:viewdetails',
        'moodle/user:viewhiddendetails', 'moodle/course:useremail', 'moodle/site:viewuseridentity', 'moodle/course:viewhiddencourses', 'moodle/course:enrolreview',
        'report/completion:view', 'moodle/site:accessallgroups'] as $capability) {
        assign_capability($capability, CAP_ALLOW, $role, $system->id, true);
    }
    role_assign($role, $reader->id, $system->id);
    $webservice->add_ws_authorised_user((object) ['externalserviceid' => $serviceid, 'userid' => $reader->id]);
    $token = \core_external\util::generate_token(EXTERNAL_TOKEN_PERMANENT, (object) ['id' => $serviceid], $reader->id, $system);

    // Curso con dos actividades que hay que completar, y otro que imparte otra persona.
    $course = $generator->create_course(['fullname' => 'Seguridad & redes', 'shortname' => 'SEG', 'enablecompletion' => 1]);
    $foreign = $generator->create_course(['fullname' => 'Curso de otra persona', 'shortname' => 'OTRO', 'enablecompletion' => 1]);
    $tasks = [];
    foreach (['Práctica 1', 'Práctica 2'] as $name) {
        $tasks[] = $generator->create_module('page', ['course' => $course->id, 'name' => $name, 'completion' => COMPLETION_TRACKING_MANUAL]);
    }
    $criteria = (object) ['id' => $course->id, 'criteria_activity' => []];
    foreach ($tasks as $task) {
        $criteria->criteria_activity[$task->cmid] = 1;
    }
    (new completion_criteria_activity())->update_config($criteria);
    foreach ([null, COMPLETION_CRITERIA_TYPE_ACTIVITY] as $type) {
        $aggregation = new completion_aggregation(['course' => $course->id, 'criteriatype' => $type]);
        $aggregation->setMethod(COMPLETION_AGGREGATION_ALL);
        $aggregation->save();
    }

    $people = [
        ['profesora', 'Carmen', 'Ruiz', 'editingteacher', 0], ['ana', 'Ana', 'García López', 'student', 2],
        ['luis', 'Luis', 'Martín Peña', 'student', 1], ['nuria', 'Nuria', 'Prieto Lago', 'student', 2],
    ];
    $completion = new completion_info(get_course($course->id));
    foreach ($people as [$username, $firstname, $lastname, $role, $done]) {
        $user = $generator->create_user(['username' => $username, 'firstname' => $firstname, 'lastname' => $lastname, 'email' => "$username@example.com"]);
        $generator->enrol_user($user->id, $course->id, $role);
        if ($username === 'profesora') {
            $generator->enrol_user($user->id, $foreign->id, 'student');
        }
        foreach (array_slice($tasks, 0, $done) as $task) {
            $completion->update_state(get_fast_modinfo($course->id)->get_cm($task->cmid), COMPLETION_COMPLETE, $user->id);
        }
    }
    $service = (object) ['id' => $serviceid];
}
echo "\n", $DB->get_field('external_tokens', 'token', ['externalserviceid' => $service->id]), "\n";
